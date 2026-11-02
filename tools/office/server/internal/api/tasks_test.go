package api_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"aioffice/internal/api"
	"aioffice/internal/hub"
	"aioffice/internal/runner"
	"aioffice/internal/state"
	"aioffice/internal/store"
)

// A run whose "claude" reads its prompt and exits: enough to see what the dashboard started.
func newTaskServer(t *testing.T, ws string, now time.Time) *httptest.Server {
	t.Helper()
	bin := filepath.Join(t.TempDir(), "claude")
	write(t, bin, "#!/bin/sh\ncat >/dev/null\n")
	if err := os.Chmod(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(filepath.Join(t.TempDir(), "office.db"), nil)
	if err != nil {
		t.Fatal(err)
	}
	rn := runner.New(runner.Config{Bin: bin, Workspace: ws})
	srv := api.New(api.Options{
		Office: state.New(state.Config{}), History: st, Hub: hub.New(), BootID: "boot-test",
		AllowedOrigins: []string{"http://127.0.0.1:5173"}, PingEvery: time.Hour, Workspace: ws, Runner: rn,
		Now: func() time.Time { return now },
	})
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(func() {
		ts.Close()
		rn.Shutdown(t.Context())
		_ = st.Close()
	})
	return ts
}

func TestStartTaskFromDescription(t *testing.T) {
	ws := t.TempDir()
	now := time.Date(2026, 11, 2, 14, 37, 0, 0, time.Local)
	ts := newTaskServer(t, ws, now)

	body := `{"command":"ticket","task":"Thêm nút dark mode vào trang settings\nnhớ lựa chọn của user"}`
	code, out := do(t, http.MethodPost, ts.URL+"/actions/runs", body, dashboard)
	if code != http.StatusCreated {
		t.Fatalf("start task = %d %s", code, out)
	}
	var run runner.Run
	if err := json.Unmarshal([]byte(out), &run); err != nil {
		t.Fatal(err)
	}
	if run.TicketKey != "TASK-202611021437" || run.Command != "ticket" || run.Prompt != "/ticket TASK-202611021437" {
		t.Fatalf("run = %+v", run)
	}
	md, err := os.ReadFile(filepath.Join(ws, "documents", run.TicketKey, "task.md"))
	if err != nil || !strings.Contains(string(md), "Thêm nút dark mode vào trang settings\nnhớ lựa chọn của user\n") {
		t.Fatalf("task.md = %q, %v", md, err)
	}

	// The list shows the task's title once /ticket wrote ticket.md.
	write(t, filepath.Join(ws, ".claude", "work", run.TicketKey, "ticket.md"), "# Task\n")
	_, list := do(t, http.MethodGet, ts.URL+"/tickets", "", nil)
	var tickets struct {
		Open    string
		Tickets []api.TicketInfo
	}
	if err := json.Unmarshal([]byte(list), &tickets); err != nil {
		t.Fatal(err)
	}
	if tickets.Open != run.TicketKey || len(tickets.Tickets) != 1 || tickets.Tickets[0].Title != "Thêm nút dark mode vào trang settings" {
		t.Fatalf("tickets = %s", list)
	}

	// One ticket at a time: no new task folder while one is open.
	if code, out := do(t, http.MethodPost, ts.URL+"/actions/runs", `{"command":"ticket","task":"another task to do"}`, dashboard); code != http.StatusConflict || !strings.Contains(out, run.TicketKey) {
		t.Fatalf("second task while one is open = %d %s", code, out)
	}
	if entries, _ := os.ReadDir(filepath.Join(ws, "documents")); len(entries) != 1 {
		t.Fatalf("documents/ has %d folders, want 1", len(entries))
	}
}

func TestStartTaskRejects(t *testing.T) {
	ws := t.TempDir()
	ts := newTaskServer(t, ws, time.Now())
	for _, body := range []string{
		`{"command":"ticket","task":"short"}`,
		`{"command":"implement","task":"a long enough description"}`,
		`{"command":"ticket","ticketKey":"ABC-1","task":"a long enough description"}`,
	} {
		if code, out := do(t, http.MethodPost, ts.URL+"/actions/runs", body, dashboard); code != http.StatusBadRequest {
			t.Fatalf("%s = %d %s, want 400", body, code, out)
		}
	}
	if code, _ := do(t, http.MethodPost, ts.URL+"/actions/runs", `{"command":"ticket","task":"a long enough description"}`, nil); code != http.StatusForbidden {
		t.Fatalf("without the dashboard header = %d, want 403", code)
	}
	if _, err := os.Stat(filepath.Join(ws, "documents")); err == nil {
		entries, _ := os.ReadDir(filepath.Join(ws, "documents"))
		if len(entries) != 0 {
			t.Fatalf("a refused task left %d folders in documents/", len(entries))
		}
	}

	ts2, _ := newWorkspaceServer(t, ws) // runs disabled
	if code, out := do(t, http.MethodPost, ts2.URL+"/actions/runs", `{"command":"ticket","task":"a long enough description"}`, dashboard); code != http.StatusServiceUnavailable {
		t.Fatalf("task with runs disabled = %d %s", code, out)
	}
}
