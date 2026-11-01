package event_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"aioffice/internal/event"
)

// expect is the {agentKey, role, state, tool, target, ticketKey, ...} part under test.
type expect struct {
	AgentKey  string
	Role      string
	State     event.State
	Tool      string
	Target    string
	TicketKey string
	Command   string
	PlanKey   string
	Attention bool
}

func pick(e event.Event) expect {
	return expect{
		AgentKey: e.AgentKey, Role: e.Role, State: e.State, Tool: e.Tool, Target: e.Target,
		TicketKey: e.TicketKey, Command: e.Command, PlanKey: e.PlanKey, Attention: e.Attention,
	}
}

func TestNormalizeFixtures(t *testing.T) {
	now := time.Date(2026, 10, 31, 12, 0, 0, 0, time.UTC)
	const lead = "sess-1:main"

	tests := []struct {
		name    string
		fixture string
		want    expect
		wantErr bool
	}{
		{name: "SessionStart: Lead sits at the desk", fixture: "session_start.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateIdle}},
		{name: "UserPromptSubmit /ticket: picks up the ticket key", fixture: "user_prompt_ticket.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateThinking, Target: "/ticket abc-123", TicketKey: "ABC-123", Command: "ticket"}},
		{name: "UserPromptSubmit /implement on several lines", fixture: "user_prompt_implement.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateThinking, Target: "/implement ABC-123", TicketKey: "ABC-123", Command: "implement"}},
		{name: "UserPromptSubmit plain: no ticket", fixture: "user_prompt_plain.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateThinking, Target: "Explain the CreateOrder function"}},
		{name: "Read: reading, relative path", fixture: "pre_read.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateReading, Tool: "Read", Target: "services/order-service/internal/order/handler.go"}},
		{name: "Grep inside a subagent", fixture: "pre_grep.json",
			want: expect{AgentKey: "sess-1:a1", Role: "ticket-analyst", State: event.StateReading, Tool: "Grep", Target: "CreateOrder in services"}},
		{name: "Glob", fixture: "pre_glob.json",
			want: expect{AgentKey: "sess-1:a1", Role: "ticket-analyst", State: event.StateReading, Tool: "Glob", Target: "**/*.go"}},
		{name: "Edit: typing", fixture: "pre_edit.json",
			want: expect{AgentKey: "sess-1:a4", Role: "backend-go", State: event.StateTyping, Tool: "Edit", Target: "services/order-service/internal/order/service.go"}},
		{name: "PreToolUse Write plan.md: not yet a written plan", fixture: "pre_write_plan.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateTyping, Tool: "Write", Target: ".claude/work/ABC-123/plan.md"}},
		{name: "PostToolUse Write plan.md: reports the plan", fixture: "post_write_plan.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateThinking, Tool: "Write", Target: ".claude/work/ABC-123/plan.md", PlanKey: "ABC-123"}},
		{name: "Bash: terminal", fixture: "pre_bash.json",
			want: expect{AgentKey: "sess-1:a3", Role: "qa-automation", State: event.StateTerminal, Tool: "Bash", Target: "cd services/order-service && go test ./..."}},
		{name: "mcp__atlassian__*: Jira board", fixture: "pre_atlassian.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateJira, Tool: "mcp__atlassian__getJiraIssue", Target: "ABC-123"}},
		{name: "mcp__db__*: server rack", fixture: "pre_db.json",
			want: expect{AgentKey: "sess-1:a2", Role: "db-reader", State: event.StateDB, Tool: "mcp__db__aggregate", Target: "app.orders"}},
		{name: "Agent: delegating", fixture: "pre_agent.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateDelegating, Tool: "Agent", Target: "backend-go: Implement BE ABC-123"}},
		{name: "Other MCP: working", fixture: "pre_other_mcp.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateWorking, Tool: "mcp__github__search_issues", Target: "order status"}},
		{name: "PermissionRequest: needs you", fixture: "permission_request.json",
			want: expect{AgentKey: "sess-1:a4", Role: "backend-go", State: event.StateWaiting, Tool: "Bash", Target: "cd services/order-service && go test -race ./...", Attention: true}},
		{name: "Notification permission_prompt", fixture: "notification_permission.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateWaiting, Target: "Claude needs your permission to use Bash", Attention: true}},
		{name: "Notification idle_prompt", fixture: "notification_idle.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateWaiting, Target: "Claude is waiting for your input", Attention: true}},
		{name: "Informational notification: state unchanged", fixture: "notification_auth.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateNone, Target: "Authenticated"}},
		{name: "SubagentStart: walks to the desk", fixture: "subagent_start.json",
			want: expect{AgentKey: "sess-1:a1", Role: "ticket-analyst", State: event.StateArriving}},
		{name: "SubagentStop: goes to the coffee corner", fixture: "subagent_stop.json",
			want: expect{AgentKey: "sess-1:a1", Role: "ticket-analyst", State: event.StateBreak}},
		{name: "Stop: Lead takes a break", fixture: "stop.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateBreak}},
		{name: "SessionEnd", fixture: "session_end.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateEnded}},
		{name: "Unknown hook: state unchanged", fixture: "unknown_hook.json",
			want: expect{AgentKey: lead, Role: "lead", State: event.StateNone}},
		{name: "Subagent without agent_type, path outside cwd kept as is", fixture: "subagent_no_type.json",
			want: expect{AgentKey: "sess-1:a9", Role: "subagent", State: event.StateReading, Tool: "Read", Target: "/etc/hosts"}},
		{name: "Malformed JSON", fixture: "invalid.json", wantErr: true},
		{name: "Missing session_id", fixture: "missing_session.json", wantErr: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			data, err := os.ReadFile(filepath.Join("testdata", tc.fixture))
			if err != nil {
				t.Fatalf("read fixture: %v", err)
			}
			got, err := event.Normalize(data, now)
			if tc.wantErr {
				if !errors.Is(err, event.ErrInvalid) {
					t.Fatalf("want ErrInvalid, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("Normalize: %v", err)
			}
			if g := pick(got); g != tc.want {
				t.Errorf("wrong result\n got:  %+v\n want: %+v", g, tc.want)
			}
			if !got.TS.Equal(now) || got.SessionID != "sess-1" || got.Project != "office-demo" || got.Hook == "" {
				t.Errorf("wrong common fields: ts=%v session=%q project=%q hook=%q", got.TS, got.SessionID, got.Project, got.Hook)
			}
		})
	}
}

func TestNormalizeProjectFallsBackToCwd(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("testdata", "no_project.json"))
	if err != nil {
		t.Fatal(err)
	}
	got, err := event.Normalize(data, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if got.Project != "other-repo" {
		t.Errorf("project = %q, want other-repo", got.Project)
	}
}

func TestParseCommand(t *testing.T) {
	tests := []struct {
		prompt, cmd, key string
	}{
		{"/ticket ABC-1", "ticket", "ABC-1"},
		{"/Implement abc-77 hurry up", "implement", "ABC-77"},
		{"/approve  XY2-9 go with option B", "approve", "XY2-9"},
		{"/review", "review", ""},
		{"/review order-service", "review", ""},
		{"/ship abc-3", "ship", "ABC-3"},
		{"/drop ABC-4 parked", "drop", "ABC-4"},
		{"/ticketing ABC-1", "", ""},
		{"please run /ticket ABC-1", "", ""},
		{"", "", ""},
	}
	for _, tc := range tests {
		t.Run(tc.prompt, func(t *testing.T) {
			cmd, key := event.ParseCommand(tc.prompt)
			if cmd != tc.cmd || key != tc.key {
				t.Errorf("ParseCommand(%q) = (%q, %q), want (%q, %q)", tc.prompt, cmd, key, tc.cmd, tc.key)
			}
		})
	}
}

func TestStopFailure(t *testing.T) {
	body := `{"hook_event_name":"StopFailure","session_id":"s","error":"rate_limit","error_details":"429 Too Many Requests"}`
	e, err := event.Normalize([]byte(body), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if e.State != event.StateIdle || e.Target != "rate_limit: 429 Too Many Requests" {
		t.Errorf("StopFailure = %+v", pick(e))
	}
	e, _ = event.Normalize([]byte(`{"hook_event_name":"StopFailure","session_id":"s"}`), time.Now())
	if e.Target != "error" {
		t.Errorf("StopFailure without details: target %q", e.Target)
	}
}

func TestTargetCutsLongValues(t *testing.T) {
	long := "echo " + strings.Repeat("x", 300)
	got := event.Target("Bash", map[string]any{"command": long}, "")
	if n := len([]rune(got)); n != 161 || !strings.HasSuffix(got, "…") {
		t.Errorf("target is %d runes (%q), want 160 + …", n, got)
	}
}
