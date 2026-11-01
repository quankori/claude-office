package api_test

import (
	"bufio"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"aioffice/internal/api"
	"aioffice/internal/hub"
	"aioffice/internal/state"
	"aioffice/internal/store"
)

func newServer(t *testing.T) *httptest.Server {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "office.db"), nil)
	if err != nil {
		t.Fatal(err)
	}
	srv := api.New(api.Options{
		Office:         state.New(state.Config{}),
		History:        st,
		Hub:            hub.New(),
		BootID:         "boot-test",
		AllowedOrigins: []string{"http://127.0.0.1:5173"},
		PingEvery:      time.Hour,
	})
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(func() {
		ts.Close()
		_ = st.Close()
	})
	return ts
}

func post(t *testing.T, url, body string, header map[string]string) int {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost, url+"/events", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	for k, v := range header {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	return resp.StatusCode
}

const (
	evStart    = `{"hook_event_name":"SessionStart","session_id":"sess-1","cwd":"/tmp/demo","project":"demo"}`
	evSubStart = `{"hook_event_name":"SubagentStart","session_id":"sess-1","cwd":"/tmp/demo","project":"demo","agent_id":"a1","agent_type":"backend-go"}`
	evPerm     = `{"hook_event_name":"PermissionRequest","session_id":"sess-1","cwd":"/tmp/demo","project":"demo","agent_id":"a1","agent_type":"backend-go","tool_name":"Bash","tool_input":{"command":"go test ./..."}}`
)

func TestPostAndState(t *testing.T) {
	ts := newServer(t)
	for _, body := range []string{evStart, evSubStart, evPerm} {
		if code := post(t, ts.URL, body, nil); code != http.StatusNoContent {
			t.Fatalf("POST /events = %d, want 204", code)
		}
	}

	resp, err := http.Get(ts.URL + "/state")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var snap state.Snapshot
	if err := json.NewDecoder(resp.Body).Decode(&snap); err != nil {
		t.Fatal(err)
	}
	if snap.Seq != 3 || snap.BootID != "boot-test" || len(snap.Agents) != 2 || len(snap.Sessions) != 1 {
		t.Fatalf("wrong snapshot: seq=%d boot=%s agents=%d sessions=%d", snap.Seq, snap.BootID, len(snap.Agents), len(snap.Sessions))
	}
	var sub *state.Agent
	for i := range snap.Agents {
		if snap.Agents[i].Key == "sess-1:a1" {
			sub = &snap.Agents[i]
		}
	}
	if sub == nil || !sub.Attention || sub.Role != "backend-go" || sub.Target != "go test ./..." {
		t.Fatalf("wrong agent a1: %+v", sub)
	}
}

func TestPostRejects(t *testing.T) {
	ts := newServer(t)
	tests := []struct {
		name   string
		body   string
		header map[string]string
		want   int
	}{
		{"malformed JSON", `{"hook_event_name":`, nil, http.StatusBadRequest},
		{"missing session_id", `{"hook_event_name":"Stop"}`, nil, http.StatusBadRequest},
		{"foreign Origin (another website)", evStart, map[string]string{"Origin": "https://evil.example"}, http.StatusForbidden},
		{"UI Origin", evStart, map[string]string{"Origin": "http://127.0.0.1:5173"}, http.StatusNoContent},
		{"body too large", `{"hook_event_name":"Stop","session_id":"s","x":"` + strings.Repeat("a", 65<<10) + `"}`, nil, http.StatusRequestEntityTooLarge},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if code := post(t, ts.URL, tc.body, tc.header); code != tc.want {
				t.Errorf("status = %d, want %d", code, tc.want)
			}
		})
	}
}

func TestStreamDeliversEvents(t *testing.T) {
	ts := newServer(t)
	resp, err := http.Get(ts.URL + "/stream")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if ct := resp.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("Content-Type = %q", ct)
	}

	lines := make(chan string, 64)
	go func() {
		defer close(lines)
		r := bufio.NewReader(resp.Body)
		for {
			l, err := r.ReadString('\n')
			if err != nil {
				return
			}
			lines <- strings.TrimRight(l, "\n")
		}
	}()
	next := func(name string) string {
		t.Helper()
		current := ""
		timeout := time.After(3 * time.Second)
		for {
			select {
			case l, ok := <-lines:
				if !ok {
					t.Fatalf("stream closed before %q arrived", name)
				}
				switch {
				case strings.HasPrefix(l, "event: "):
					current = strings.TrimPrefix(l, "event: ")
				case strings.HasPrefix(l, "data: ") && current == name:
					return strings.TrimPrefix(l, "data: ")
				}
			case <-timeout:
				t.Fatalf("event %q never arrived", name)
			}
		}
	}

	if hello := next("hello"); !strings.Contains(hello, `"bootId":"boot-test"`) {
		t.Fatalf("hello = %s", hello)
	}
	if code := post(t, ts.URL, evSubStart, nil); code != http.StatusNoContent {
		t.Fatalf("POST = %d", code)
	}
	var msg struct {
		Seq   int64       `json:"seq"`
		Agent state.Agent `json:"agent"`
		Lead  *state.Agent
	}
	if err := json.Unmarshal([]byte(next("event")), &msg); err != nil {
		t.Fatal(err)
	}
	if msg.Seq != 1 || msg.Agent.Key != "sess-1:a1" || msg.Agent.State != "arriving" || msg.Lead == nil {
		t.Fatalf("wrong SSE event: %+v", msg)
	}
}

func TestHistory(t *testing.T) {
	ts := newServer(t)
	for _, body := range []string{evStart, evSubStart, evPerm} {
		post(t, ts.URL, body, nil)
	}
	type page struct {
		Items []struct {
			Seq int64 `json:"seq"`
		} `json:"items"`
		NextBefore int64 `json:"nextBefore"`
	}
	get := func(query string) page {
		t.Helper()
		resp, err := http.Get(ts.URL + "/history?" + query)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var p page
		if err := json.NewDecoder(resp.Body).Decode(&p); err != nil {
			t.Fatal(err)
		}
		return p
	}

	// History is written asynchronously: wait for all 3 events before checking pagination.
	deadline := time.Now().Add(3 * time.Second)
	for len(get("session=sess-1").Items) < 3 {
		if time.Now().After(deadline) {
			t.Fatal("history never reached 3 events")
		}
		time.Sleep(20 * time.Millisecond)
	}

	first := get("session=sess-1&limit=2")
	if len(first.Items) != 2 || first.Items[0].Seq != 3 || first.NextBefore != 2 {
		t.Fatalf("wrong page 1: %+v", first)
	}
	second := get("session=sess-1&limit=2&before=2")
	if len(second.Items) != 1 || second.Items[0].Seq != 1 || second.NextBefore != 0 {
		t.Fatalf("wrong page 2: %+v", second)
	}
}
