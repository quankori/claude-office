package state_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"aioffice/internal/event"
	"aioffice/internal/state"
)

var t0 = time.Date(2026, 10, 31, 12, 0, 0, 0, time.UTC)

func ev(sec int, hook, agentID, role string, st event.State) event.Event {
	e := event.Event{
		TS: t0.Add(time.Duration(sec) * time.Second), SessionID: "s1", Project: "demo", Cwd: "/tmp/demo",
		Hook: hook, State: st, AgentKey: "s1:main", Role: event.RoleLead,
	}
	if agentID != "" {
		e.AgentID, e.AgentKey, e.Role = agentID, "s1:"+agentID, role
	}
	return e
}

func newOffice() *state.Office {
	return state.New(state.Config{StaleAfter: 10 * time.Minute, PurgeAfter: time.Hour})
}

func TestAgentLifecycle(t *testing.T) {
	o := newOffice()
	o.Apply(ev(0, "SessionStart", "", "", event.StateIdle))

	ch := o.Apply(ev(1, "SubagentStart", "a1", "ticket-analyst", event.StateArriving))
	if ch.Agent.State != event.StateArriving || ch.Agent.Role != "ticket-analyst" {
		t.Fatalf("SubagentStart: %+v", ch.Agent)
	}

	read := ev(5, "PreToolUse", "a1", "ticket-analyst", event.StateReading)
	read.Tool, read.Target = "Read", "services/a/main.go"
	ch = o.Apply(read)
	if ch.Agent.State != event.StateReading || ch.Agent.Target != "services/a/main.go" || !ch.Agent.StateSince.Equal(read.TS) {
		t.Fatalf("Read: %+v", ch.Agent)
	}

	perm := ev(6, "PermissionRequest", "a1", "ticket-analyst", event.StateWaiting)
	perm.Tool, perm.Target, perm.Attention = "Bash", "git log", true
	if ch = o.Apply(perm); !ch.Agent.Attention {
		t.Fatalf("PermissionRequest must set attention: %+v", ch.Agent)
	}

	post := ev(8, "PostToolUse", "a1", "ticket-analyst", event.StateThinking)
	post.Tool, post.Target = "Bash", "git log"
	if ch = o.Apply(post); ch.Agent.Attention || ch.Agent.Tool != "Bash" {
		t.Fatalf("PostToolUse must clear attention and keep the last tool: %+v", ch.Agent)
	}

	info := ev(9, "Notification", "a1", "ticket-analyst", event.StateNone)
	if ch = o.Apply(info); ch.Agent.State != event.StateThinking {
		t.Fatalf("an event without a state changed the state: %+v", ch.Agent)
	}

	if ch = o.Apply(ev(10, "SubagentStop", "a1", "", event.StateBreak)); ch.Agent.State != event.StateBreak || ch.Agent.Tool != "" {
		t.Fatalf("SubagentStop: %+v", ch.Agent)
	}
	if ch.Agent.Role != "ticket-analyst" {
		t.Fatalf("role lost when the event has no agent_type: %q", ch.Agent.Role)
	}
}

func TestLeadCreatedImplicitly(t *testing.T) {
	o := newOffice()
	ch := o.Apply(ev(0, "SubagentStart", "a1", "backend-go", event.StateArriving))
	if ch.Lead == nil || ch.Lead.Key != "s1:main" || ch.Lead.Role != event.RoleLead {
		t.Fatalf("want an implicit Lead, got %+v", ch.Lead)
	}
	if ch = o.Apply(ev(1, "PreToolUse", "a1", "backend-go", event.StateTyping)); ch.Lead != nil {
		t.Fatalf("the Lead must not be created twice")
	}
	snap := o.Snapshot(t0.Add(2*time.Second), "boot", 2)
	if len(snap.Agents) != 2 || len(snap.Sessions) != 1 {
		t.Fatalf("snapshot: %d agents, %d sessions", len(snap.Agents), len(snap.Sessions))
	}
}

func TestPlanApprovalFlow(t *testing.T) {
	o := newOffice()
	ticket := ev(0, "UserPromptSubmit", "", "", event.StateThinking)
	ticket.Command, ticket.TicketKey = "ticket", "ABC-1"
	if ch := o.Apply(ticket); ch.Session.TicketKey != "ABC-1" || ch.PlansChanged {
		t.Fatalf("/ticket: %+v", ch)
	}

	write := ev(5, "PostToolUse", "", "", event.StateThinking)
	write.Tool, write.PlanKey = "Write", "ABC-1"
	ch := o.Apply(write)
	if !ch.PlansChanged || len(ch.Plans) != 1 || ch.Plans[0].Status != state.PlanWaiting {
		t.Fatalf("writing plan.md must create a WAITING_APPROVAL plan: %+v", ch.Plans)
	}

	approve := ev(10, "UserPromptSubmit", "", "", event.StateThinking)
	approve.Command, approve.TicketKey = "approve", "ABC-1"
	if ch = o.Apply(approve); !ch.PlansChanged || ch.Plans[0].Status != state.PlanApproved {
		t.Fatalf("/approve must switch to APPROVED: %+v", ch.Plans)
	}

	edit := ev(12, "PostToolUse", "", "", event.StateThinking)
	edit.Tool, edit.PlanKey = "Edit", "ABC-1"
	if ch = o.Apply(edit); ch.PlansChanged {
		t.Fatalf("editing the plan after /approve must not go back to WAITING: %+v", ch.Plans)
	}
}

func TestPlanStatusFromFile(t *testing.T) {
	dir := t.TempDir()
	planDir := filepath.Join(dir, ".claude", "work", "ABC-2")
	if err := os.MkdirAll(planDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(planDir, "plan.md"), []byte("# Plan ABC-2\n\nStatus: APPROVED\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	o := state.New(state.Config{ReadPlanStatus: state.ReadPlanStatusFile})
	e := ev(0, "PostToolUse", "", "", event.StateThinking)
	e.Cwd, e.Tool, e.PlanKey = dir, "Write", "ABC-2"
	ch := o.Apply(e)
	if len(ch.Plans) != 1 || ch.Plans[0].Status != state.PlanApproved || ch.Plans[0].Source != "file" {
		t.Fatalf("want the status read from the file: %+v", ch.Plans)
	}

	if _, ok := state.ReadPlanStatusFile(dir, "../../etc"); ok {
		t.Fatal("a malformed key must be rejected")
	}
	if _, ok := state.ReadPlanStatusFile("relative/dir", "ABC-2"); ok {
		t.Fatal("a relative cwd must be rejected")
	}
}

func TestStaleAndPurge(t *testing.T) {
	o := newOffice()
	o.Apply(ev(0, "SessionStart", "", "", event.StateIdle))
	o.Apply(ev(0, "SubagentStart", "a1", "qa-automation", event.StateArriving))
	o.Apply(ev(30*60, "PreToolUse", "", "", event.StateReading)) // the Lead is still active at minute 30

	snap := o.Snapshot(t0.Add(11*time.Minute), "boot", 3)
	for _, a := range snap.Agents {
		if a.Key == "s1:a1" && !a.Stale {
			t.Errorf("an agent silent for 11 minutes must be stale")
		}
	}

	p := o.Purge(t0.Add(61 * time.Minute))
	if len(p.AgentKeys) != 1 || p.AgentKeys[0] != "s1:a1" || len(p.SessionIDs) != 0 {
		t.Fatalf("minute 61: want s1:a1 purged, got %+v", p)
	}
	p = o.Purge(t0.Add(91 * time.Minute))
	if len(p.AgentKeys) != 1 || len(p.SessionIDs) != 1 {
		t.Fatalf("minute 91: want the Lead and the session purged, got %+v", p)
	}
	if !o.Purge(t0.Add(92 * time.Minute)).Empty() {
		t.Fatal("the next purge must be empty")
	}
}

func TestReadPlanStatusFileDoneAndDropped(t *testing.T) {
	cwd := t.TempDir()
	dir := filepath.Join(cwd, ".claude", "work", "ABC-9")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "plan.md"), []byte("Status: APPROVED\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if st, ok := state.ReadPlanStatusFile(cwd, "ABC-9"); !ok || st != state.PlanApproved {
		t.Fatalf("status = %q, %v", st, ok)
	}
	if err := os.WriteFile(filepath.Join(dir, "done.md"), []byte("shipped\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if st, _ := state.ReadPlanStatusFile(cwd, "ABC-9"); st != state.PlanDone {
		t.Fatalf("status with done.md = %q, want DONE", st)
	}
	if _, ok := state.ReadPlanStatusFile("relative/path", "ABC-9"); ok {
		t.Fatal("a relative folder must be refused")
	}
}

func TestStopFailureAndRemove(t *testing.T) {
	o := newOffice()
	o.Apply(ev(0, "SessionStart", "", "", event.StateIdle))
	o.Apply(ev(1, "SubagentStart", "a1", "qa-automation", event.StateArriving))
	fail := ev(2, "StopFailure", "", "", event.StateIdle)
	fail.Target = "overloaded"
	if ch := o.Apply(fail); ch.Session.Error != "overloaded" {
		t.Fatalf("StopFailure should set the session error: %+v", ch.Session)
	}
	if ch := o.Apply(ev(3, "UserPromptSubmit", "", "", event.StateThinking)); ch.Session.Error != "" {
		t.Fatalf("a new prompt clears the error: %+v", ch.Session)
	}

	if p := o.Remove("s1", t0.Add(time.Second)); len(p.SessionIDs) != 0 {
		t.Fatalf("a session seen after notAfter is kept: %+v", p)
	}
	p := o.Remove("s1", time.Time{})
	if len(p.SessionIDs) != 1 || len(p.AgentKeys) != 2 {
		t.Fatalf("Remove: %+v", p)
	}
	if snap := o.Snapshot(t0, "b", 0); len(snap.Sessions) != 0 || len(snap.Agents) != 0 {
		t.Fatalf("state after Remove: %+v", snap)
	}
}
