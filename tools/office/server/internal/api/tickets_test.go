package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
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

func newWorkspaceServer(t *testing.T, ws string) (*httptest.Server, *api.Server) {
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
		Workspace:      ws,
		Runner:         runner.New(runner.Config{Workspace: ws, Problem: "not in tests"}),
		Dismissals:     st,
	})
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(func() {
		ts.Close()
		_ = st.Close()
	})
	return ts, srv
}

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func gitIn(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"}, args...)...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

func TestTicketsDocsAndDiff(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	ws := t.TempDir()
	repo := filepath.Join(ws, "services", "api")
	write(t, filepath.Join(repo, "main.go"), "package main\n\nfunc main() {}\n")
	gitIn(t, repo, "init", "-q", "-b", "main")
	gitIn(t, repo, "add", ".")
	gitIn(t, repo, "commit", "-q", "-m", "init")
	base := gitIn(t, repo, "rev-parse", "HEAD")
	gitIn(t, repo, "switch", "-q", "-c", "feature/ABC-1-demo")
	write(t, filepath.Join(repo, "main.go"), "package main\n\nfunc main() { println(1) }\n")
	write(t, filepath.Join(repo, "new.go"), "package main\n")

	work := filepath.Join(ws, ".claude", "work")
	write(t, filepath.Join(work, "ABC-1", "ticket.md"), "# ABC-1\n")
	write(t, filepath.Join(work, "ABC-1", "plan.md"), "# Plan\n\nStatus: APPROVED\n")
	write(t, filepath.Join(work, "ABC-1", "state.md"), "# State ABC-1\n\n"+
		"| Git repo | Mode | Default branch | Base SHA | Branch | Affected paths |\n|---|---|---|---|---|---|\n"+
		"| services/api | new branch | main | "+base+" | feature/ABC-1-demo | services/api |\n"+
		"| ../outside | new branch | main | "+base+" | feature/ABC-1-demo | x |\n\n## Log\n- created\n")
	write(t, filepath.Join(work, "ABC-0", "plan.md"), "Status: APPROVED\n")
	write(t, filepath.Join(work, "ABC-0", "done.md"), "done\n")

	ts, _ := newWorkspaceServer(t, ws)

	code, body := do(t, http.MethodGet, ts.URL+"/tickets", "", nil)
	var list struct {
		Open    string
		Tickets []api.TicketInfo
	}
	if code != http.StatusOK || json.Unmarshal([]byte(body), &list) != nil {
		t.Fatalf("GET /tickets = %d %s", code, body)
	}
	if list.Open != "ABC-1" || len(list.Tickets) != 2 || list.Tickets[0].Status != "APPROVED" || list.Tickets[1].Status != "DONE" {
		t.Fatalf("tickets: %+v", list)
	}
	if got := strings.Join(list.Tickets[0].Docs, ","); got != "ticket,plan,state" {
		t.Fatalf("docs = %s", got)
	}

	if code, body := do(t, http.MethodGet, ts.URL+"/tickets/ABC-1/docs/plan", "", nil); code != http.StatusOK || !strings.Contains(body, "Status: APPROVED") {
		t.Fatalf("GET plan doc = %d %s", code, body)
	}
	for _, bad := range []string{"/tickets/ABC-1/docs/secrets", "/tickets/abc-1/docs/plan", "/tickets/ABC-1/docs/review"} {
		if code, _ := do(t, http.MethodGet, ts.URL+bad, "", nil); code == http.StatusOK {
			t.Errorf("GET %s should fail", bad)
		}
	}

	code, body = do(t, http.MethodGet, ts.URL+"/tickets/ABC-1/diff", "", nil)
	var diff struct{ Repos []api.RepoDiff }
	if code != http.StatusOK || json.Unmarshal([]byte(body), &diff) != nil || len(diff.Repos) != 2 {
		t.Fatalf("GET diff = %d %s", code, body)
	}
	d := diff.Repos[0]
	if d.Error != "" || !d.Live || !strings.Contains(d.Patch, "+func main() { println(1) }") ||
		!strings.Contains(d.Patch, "diff --git a/new.go b/new.go\nnew file mode 100644") {
		t.Fatalf("diff of services/api: %+v", d)
	}
	if diff.Repos[1].Error == "" || diff.Repos[1].Patch != "" {
		t.Fatalf("a repo outside the workspace must not be read: %+v", diff.Repos[1])
	}

	// Another branch checked out: only what the ticket branch committed (nothing yet).
	gitIn(t, repo, "stash", "-q", "-u")
	gitIn(t, repo, "switch", "-q", "main")
	_, body = do(t, http.MethodGet, ts.URL+"/tickets/ABC-1/diff", "", nil)
	if json.Unmarshal([]byte(body), &diff) != nil || diff.Repos[0].Live || diff.Repos[0].Patch != "" || diff.Repos[0].Current != "main" {
		t.Fatalf("diff with main checked out: %+v", diff.Repos[0])
	}
}

func TestDismissSessions(t *testing.T) {
	ts, _ := newWorkspaceServer(t, t.TempDir())
	if code := post(t, ts.URL, evStart, nil); code != http.StatusNoContent {
		t.Fatalf("POST /events = %d", code)
	}
	body := `{"ids":["sess-1"]}`
	if code, _ := do(t, http.MethodPost, ts.URL+"/actions/dismiss", body, nil); code != http.StatusForbidden {
		t.Fatalf("dismiss without the dashboard header = %d, want 403", code)
	}
	if code, out := do(t, http.MethodPost, ts.URL+"/actions/dismiss", body, dashboard); code != http.StatusOK || !strings.Contains(out, `"removed":["sess-1"]`) {
		t.Fatalf("dismiss = %d %s", code, out)
	}
	_, state := do(t, http.MethodGet, ts.URL+"/state", "", nil)
	if strings.Contains(state, "sess-1") {
		t.Fatalf("the cleared session is still in /state: %s", state)
	}
}

func TestRunPermissionsAndDisabledRuns(t *testing.T) {
	ts, srv := newWorkspaceServer(t, t.TempDir())
	if code, out := do(t, http.MethodPost, ts.URL+"/actions/runs", `{"command":"ticket","ticketKey":"ABC-1"}`, dashboard); code != http.StatusServiceUnavailable {
		t.Fatalf("start with runs disabled = %d %s", code, out)
	}
	if code, _ := do(t, http.MethodPost, ts.URL+"/actions/runs", `{"command":"ticket","ticketKey":"ABC-1"}`, nil); code != http.StatusForbidden {
		t.Fatalf("start without the dashboard header = %d, want 403", code)
	}

	answer := make(chan bool, 1)
	go func() {
		ok, _ := srv.Ask(context.Background(), runner.PermissionRequest{RunID: "r1", SessionID: "s9", TicketKey: "ABC-1", Tool: "Bash", Target: "git push"})
		answer <- ok
	}()
	var id string
	for i := 0; i < 100 && id == ""; i++ {
		_, body := do(t, http.MethodGet, ts.URL+"/state", "", nil)
		var snap struct {
			Permissions []api.Permission
		}
		_ = json.Unmarshal([]byte(body), &snap)
		if len(snap.Permissions) == 1 && snap.Permissions[0].RunID == "r1" && snap.Permissions[0].TicketKey == "ABC-1" {
			id = snap.Permissions[0].ID
		}
		time.Sleep(10 * time.Millisecond)
	}
	if id == "" {
		t.Fatal("the run's permission prompt did not show up in /state")
	}
	if code, _ := do(t, http.MethodPost, ts.URL+"/permissions/"+id+"/decide", `{"decision":"allow"}`, dashboard); code != http.StatusNoContent {
		t.Fatalf("decide = %d", code)
	}
	select {
	case ok := <-answer:
		if !ok {
			t.Fatal("Ask should return allow")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Ask did not return")
	}
}
