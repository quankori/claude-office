package api_test

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func do(t *testing.T, method, url, body string, header map[string]string) (int, string) {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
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
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b)
}

var dashboard = map[string]string{"X-AI-Office": "1", "Origin": "http://127.0.0.1:5173"}

func newPermission(t *testing.T, base, wait string) string {
	t.Helper()
	if code := post(t, base, evStart, nil); code != http.StatusNoContent {
		t.Fatalf("POST /events = %d", code)
	}
	code, body := do(t, http.MethodPost, base+"/permissions?wait="+wait, evPerm, nil)
	if code != http.StatusCreated {
		t.Fatalf("POST /permissions = %d %s", code, body)
	}
	var out struct{ ID string }
	if err := json.Unmarshal([]byte(body), &out); err != nil || out.ID == "" {
		t.Fatalf("no id in %s", body)
	}
	return out.ID
}

func TestPermissionAnsweredInDashboard(t *testing.T) {
	ts := newServer(t)
	id := newPermission(t, ts.URL, "10")

	_, stateBody := do(t, http.MethodGet, ts.URL+"/state", "", nil)
	if !strings.Contains(stateBody, `"tool":"Bash"`) || !strings.Contains(stateBody, id) {
		t.Fatalf("/state does not list the pending permission: %s", stateBody)
	}

	got := make(chan string, 1)
	go func() {
		_, body := do(t, http.MethodGet, ts.URL+"/permissions/"+id+"/wait", "", nil)
		got <- body
	}()
	time.Sleep(100 * time.Millisecond)

	if code, _ := do(t, http.MethodPost, ts.URL+"/permissions/"+id+"/decide", `{"decision":"allow"}`, nil); code != http.StatusForbidden {
		t.Fatalf("decide without the dashboard header = %d, want 403", code)
	}
	evil := map[string]string{"X-AI-Office": "1", "Origin": "https://evil.example"}
	if code, _ := do(t, http.MethodPost, ts.URL+"/permissions/"+id+"/decide", `{"decision":"allow"}`, evil); code != http.StatusForbidden {
		t.Fatalf("decide from a foreign origin = %d, want 403", code)
	}
	if code, body := do(t, http.MethodPost, ts.URL+"/permissions/"+id+"/decide", `{"decision":"allow"}`, dashboard); code != http.StatusNoContent {
		t.Fatalf("decide = %d %s", code, body)
	}
	select {
	case body := <-got:
		if !strings.Contains(body, `"decision":"allow"`) {
			t.Fatalf("wait returned %s", body)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("wait did not return after the decision")
	}
	if code, _ := do(t, http.MethodPost, ts.URL+"/permissions/"+id+"/decide", `{"decision":"deny"}`, dashboard); code != http.StatusGone {
		t.Fatalf("second decision = %d, want 410", code)
	}
}

func TestPermissionTimesOut(t *testing.T) {
	ts := newServer(t)
	id := newPermission(t, ts.URL, "1")
	_, body := do(t, http.MethodGet, ts.URL+"/permissions/"+id+"/wait", "", nil)
	if !strings.Contains(body, `"decision":"timeout"`) {
		t.Fatalf("wait = %s, want timeout", body)
	}
	_, stateBody := do(t, http.MethodGet, ts.URL+"/state", "", nil)
	if strings.Contains(stateBody, id) {
		t.Fatal("an expired request is still listed")
	}
}

const waitingPlan = "# Plan ABC-1: demo\n\nStatus: WAITING_APPROVAL\nTicket: x\n\n## 1. Summary\nText.\n\nSTATUS: WAITING_APPROVAL\n"

func TestApprovePlanFromDashboard(t *testing.T) {
	ts := newServer(t)
	cwd := t.TempDir()
	dir := filepath.Join(cwd, ".claude", "work", "ABC-1")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "plan.md"), []byte(waitingPlan), 0o644); err != nil {
		t.Fatal(err)
	}
	approve := `{"cwd":"` + cwd + `","ticketKey":"ABC-1"}`

	// Unknown folder: no session works there yet.
	if code, _ := do(t, http.MethodPost, ts.URL+"/plan/approve", approve, dashboard); code != http.StatusNotFound {
		t.Fatalf("approve in an unknown folder = %d, want 404", code)
	}
	start := `{"hook_event_name":"SessionStart","session_id":"s-plan","cwd":"` + cwd + `","project":"demo"}`
	if code := post(t, ts.URL, start, nil); code != http.StatusNoContent {
		t.Fatalf("POST /events = %d", code)
	}

	code, body := do(t, http.MethodGet, ts.URL+"/plan?cwd="+cwd+"&key=ABC-1", "", nil)
	if code != http.StatusOK || !strings.Contains(body, "WAITING_APPROVAL") {
		t.Fatalf("GET /plan = %d %s", code, body)
	}
	if code, _ := do(t, http.MethodPost, ts.URL+"/plan/approve", approve, nil); code != http.StatusForbidden {
		t.Fatalf("approve without the dashboard header = %d, want 403", code)
	}
	if code, body := do(t, http.MethodPost, ts.URL+"/plan/approve", approve, dashboard); code != http.StatusOK || !strings.Contains(body, `"APPROVED"`) {
		t.Fatalf("approve = %d %s", code, body)
	}

	plan, _ := os.ReadFile(filepath.Join(dir, "plan.md"))
	if !strings.HasPrefix(string(plan), "# Plan ABC-1: demo\n\nStatus: APPROVED\n") || !strings.HasSuffix(string(plan), "STATUS: APPROVED\n") {
		t.Fatalf("plan.md after approval:\n%s", plan)
	}
	approval, err := os.ReadFile(filepath.Join(dir, "approval.md"))
	if err != nil || !strings.Contains(string(approval), "# Approval ABC-1") || !strings.Contains(string(approval), "(AI Office dashboard)") {
		t.Fatalf("approval.md:\n%s (%v)", approval, err)
	}
	if code, _ := do(t, http.MethodPost, ts.URL+"/plan/approve", approve, dashboard); code != http.StatusConflict {
		t.Fatalf("approving twice = %d, want 409", code)
	}
}
