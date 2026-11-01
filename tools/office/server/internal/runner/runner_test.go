package runner

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

// The test binary doubles as a fake Claude Code: with RUNNER_FAKE_CLAUDE set it speaks the stream-json protocol.
func TestMain(m *testing.M) {
	if os.Getenv("RUNNER_FAKE_CLAUDE") != "" {
		os.Exit(fakeClaude())
	}
	os.Exit(m.Run())
}

func fakeClaude() int {
	mode := os.Getenv("RUNNER_FAKE_MODE")
	out := json.NewEncoder(os.Stdout)
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 1<<20), 1<<20)
	resume := strings.Contains(strings.Join(os.Args, " "), "--resume")
	for in.Scan() {
		var m map[string]any
		if json.Unmarshal(in.Bytes(), &m) != nil || m["type"] != "user" {
			continue
		}
		prompt := m["message"].(map[string]any)["content"].(string)
		switch mode {
		case "blocked":
			_ = out.Encode(map[string]any{"type": "system", "subtype": "informational", "level": "warning",
				"prompt_submit_outcome": map[string]any{"kind": "blocked_by_hook", "reason": "One ticket at a time: ABC-9 is still open"}})
			_ = out.Encode(map[string]any{"type": "result", "subtype": "success", "result": ""})
			for in.Scan() {
			}
			return 0
		case "fail":
			fmt.Fprintln(os.Stderr, "API Error: overloaded")
			return 3
		case "hang":
			time.Sleep(time.Minute)
			return 0
		}
		_ = out.Encode(map[string]any{"type": "system", "subtype": "init"})
		_ = out.Encode(map[string]any{"type": "assistant", "parent_tool_use_id": nil, "message": map[string]any{
			"content": []any{map[string]any{"type": "tool_use", "name": "Bash", "input": map[string]any{"command": "git push"}}},
		}})
		_ = out.Encode(map[string]any{"type": "control_request", "request_id": "r1", "request": map[string]any{
			"subtype": "can_use_tool", "tool_name": "Bash", "input": map[string]any{"command": "git push"},
		}})
		decision := "none"
		for in.Scan() {
			var resp struct {
				Type     string `json:"type"`
				Response struct {
					RequestID string `json:"request_id"`
					Response  struct {
						Behavior string `json:"behavior"`
					} `json:"response"`
				} `json:"response"`
			}
			if json.Unmarshal(in.Bytes(), &resp) == nil && resp.Type == "control_response" && resp.Response.RequestID == "r1" {
				decision = resp.Response.Response.Behavior
				break
			}
		}
		text := fmt.Sprintf("prompt=%s decision=%s resume=%v", prompt, decision, resume)
		_ = out.Encode(map[string]any{"type": "assistant", "parent_tool_use_id": nil, "message": map[string]any{
			"content": []any{map[string]any{"type": "text", "text": "working"}},
		}})
		_ = out.Encode(map[string]any{"type": "result", "subtype": "success", "result": text, "total_cost_usd": 0.5})
		// Like Claude Code, wait for stdin to close before exiting.
		for in.Scan() {
		}
		return 0
	}
	return 0
}

type fakeHost struct {
	allow bool
	mu    sync.Mutex
	asked []PermissionRequest
}

func (h *fakeHost) Ask(_ context.Context, req PermissionRequest) (bool, string) {
	h.mu.Lock()
	h.asked = append(h.asked, req)
	h.mu.Unlock()
	return h.allow, "denied in test"
}
func (h *fakeHost) RunChanged(Run)           {}
func (h *fakeHost) RunLog(string, []LogLine) {}

func newTestRunner(t *testing.T, mode string, host *fakeHost) *Runner {
	t.Helper()
	t.Setenv("RUNNER_FAKE_CLAUDE", "1")
	t.Setenv("RUNNER_FAKE_MODE", mode)
	bin, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	r := New(Config{Bin: bin, Workspace: t.TempDir()})
	r.Attach(host)
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		r.Shutdown(ctx)
	})
	return r
}

func waitDone(t *testing.T, r *Runner, id string) (Run, []LogLine) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		run, log, _ := r.Get(id)
		if run.Status != StatusRunning {
			return run, log
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("run %s did not end", id)
	return Run{}, nil
}

func kinds(log []LogLine) string {
	var k []string
	for _, l := range log {
		k = append(k, l.Kind)
	}
	return strings.Join(k, ",")
}

func TestRunAllowedThenReply(t *testing.T) {
	host := &fakeHost{allow: true}
	r := newTestRunner(t, "ok", host)
	run, err := r.Start("implement", "abc-12", "")
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != StatusRunning || run.TicketKey != "ABC-12" || run.SessionID == "" {
		t.Fatalf("unexpected run: %+v", run)
	}
	if _, err := r.Start("ticket", "ABC-13", ""); !errors.Is(err, ErrBusy) {
		t.Fatalf("second start while running: want ErrBusy, got %v", err)
	}
	if !r.Running(run.SessionID) {
		t.Fatal("Running should report the session")
	}
	done, log := waitDone(t, r, run.ID)
	if done.Status != StatusFinished || done.Result != "prompt=/implement ABC-12 decision=allow resume=false" {
		t.Fatalf("unexpected result: %+v", done)
	}
	if got := kinds(log); got != "user,tool,text,result" {
		t.Fatalf("log kinds = %s", got)
	}
	if log[1].Text != "Bash: git push" {
		t.Fatalf("tool line = %q", log[1].Text)
	}
	if len(host.asked) != 1 || host.asked[0].Target != "git push" || host.asked[0].SessionID != run.SessionID {
		t.Fatalf("asked = %+v", host.asked)
	}

	if _, err := r.Reply(run.ID, "  yes, go on  "); err != nil {
		t.Fatal(err)
	}
	again, _ := waitDone(t, r, run.ID)
	if again.Turns != 2 || again.Result != "prompt=yes, go on decision=allow resume=true" || again.CostUSD != 1 {
		t.Fatalf("reply: %+v", again)
	}
}

func TestRunDenied(t *testing.T) {
	r := newTestRunner(t, "ok", &fakeHost{allow: false})
	run, err := r.Start("ship", "ABC-12", "")
	if err != nil {
		t.Fatal(err)
	}
	done, log := waitDone(t, r, run.ID)
	if !strings.Contains(done.Result, "decision=deny") {
		t.Fatalf("result = %q", done.Result)
	}
	if !strings.Contains(kinds(log), "info") {
		t.Fatalf("a denied prompt should be logged: %s", kinds(log))
	}
}

func TestRunFailed(t *testing.T) {
	r := newTestRunner(t, "fail", &fakeHost{})
	run, err := r.Start("ticket", "ABC-12", "")
	if err != nil {
		t.Fatal(err)
	}
	done, log := waitDone(t, r, run.ID)
	if done.Status != StatusFailed || !strings.Contains(done.Error, "overloaded") || done.EndedAt == nil {
		t.Fatalf("unexpected: %+v", done)
	}
	if log[len(log)-1].Kind != "error" {
		t.Fatalf("last log line should be the error: %+v", log)
	}
}

func TestRunBlockedByHook(t *testing.T) {
	r := newTestRunner(t, "blocked", &fakeHost{})
	run, err := r.Start("ticket", "ABC-12", "")
	if err != nil {
		t.Fatal(err)
	}
	done, log := waitDone(t, r, run.ID)
	if done.Status != StatusBlocked || done.Error != "One ticket at a time: ABC-9 is still open" {
		t.Fatalf("unexpected: %+v", done)
	}
	if last := log[len(log)-1]; last.Kind != "error" || !strings.Contains(last.Text, "ABC-9") {
		t.Fatalf("the reason should be logged: %+v", log)
	}
}

func TestRunStopped(t *testing.T) {
	r := newTestRunner(t, "hang", &fakeHost{})
	run, err := r.Start("ticket", "ABC-12", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.Stop(run.ID); err != nil {
		t.Fatal(err)
	}
	done, _ := waitDone(t, r, run.ID)
	if done.Status != StatusStopped {
		t.Fatalf("status = %s", done.Status)
	}
	r.Forget(run.SessionID)
	if len(r.List()) != 0 {
		t.Fatal("Forget should drop the stopped run")
	}
}

func TestStartValidates(t *testing.T) {
	r := newTestRunner(t, "ok", &fakeHost{})
	for _, c := range []struct{ cmd, key, notes string }{
		{"ticket", "not a key", ""},
		{"rm", "ABC-1", ""},
		{"implement", "ABC-1", "and also push to main"},
	} {
		if _, err := r.Start(c.cmd, c.key, c.notes); !errors.Is(err, ErrInvalid) {
			t.Errorf("%+v: want ErrInvalid, got %v", c, err)
		}
	}
	disabled := New(Config{Problem: "no claude"})
	if _, err := disabled.Start("ticket", "ABC-1", ""); !errors.Is(err, ErrDisabled) {
		t.Errorf("disabled runner: got %v", err)
	}
}

func TestArgsKeepTheGuards(t *testing.T) {
	for mode, want := range map[string]string{"": "default", "acceptEdits": "acceptEdits", "bypassPermissions": "default"} {
		args := strings.Join(New(Config{PermissionMode: mode}).args("sid", false), " ")
		if !strings.Contains(args, "--permission-mode "+want) || !strings.Contains(args, "--permission-prompt-tool stdio") ||
			!strings.HasSuffix(args, "--session-id sid") {
			t.Errorf("mode %q: %s", mode, args)
		}
	}
	if args := strings.Join(New(Config{}).args("sid", true), " "); !strings.HasSuffix(args, "--resume sid") {
		t.Errorf("resume: %s", args)
	}
}

func TestReadLineCutsLongLines(t *testing.T) {
	br := bufio.NewReaderSize(strings.NewReader(strings.Repeat("x", 100)+"\nok\n"), 16)
	long, err := readLine(br, 10)
	if err != nil || string(long) != "xxxxxxxxxx" {
		t.Fatalf("long = %q, %v", long, err)
	}
	next, _ := readLine(br, 10)
	if string(next) != "ok" {
		t.Fatalf("next = %q", next)
	}
}

func TestExtVersionOrder(t *testing.T) {
	a := extVersion("/h/.vscode-server/extensions/anthropic.claude-code-2.1.99-linux-x64/resources/native-binary/claude")
	b := extVersion("/h/.vscode-server/extensions/anthropic.claude-code-2.1.314-linux-x64/resources/native-binary/claude")
	if !newerVersion(b, a) || newerVersion(a, b) {
		t.Fatalf("2.1.314 should be newer than 2.1.99: %v %v", a, b)
	}
}
