// Package event normalizes the JSON sent by .claude/hooks/office-emit.sh into office events:
// who (agentKey, role) is doing what (state, tool, target).
package event

import (
	"errors"
	"time"
)

// State is how a character is shown in the office.
type State string

const (
	StateNone       State = "" // the event does not change state (e.g. unknown hook, informational notification)
	StateIdle       State = "idle"
	StateThinking   State = "thinking"
	StateReading    State = "reading"
	StateTyping     State = "typing"
	StateTerminal   State = "terminal"
	StateJira       State = "jira"
	StateDB         State = "db"
	StateDelegating State = "delegating"
	StateWorking    State = "working"
	StateWaiting    State = "waiting"
	StateArriving   State = "arriving"
	StateBreak      State = "break"
	StateEnded      State = "ended"
)

// RoleLead is the role of the main session (the Lead).
const RoleLead = "lead"

// ErrInvalid: the body is not valid JSON or lacks a required field.
var ErrInvalid = errors.New("invalid event")

// Event is a normalized event.
type Event struct {
	Seq       int64     `json:"seq"`
	TS        time.Time `json:"ts"`
	SessionID string    `json:"sessionId"`
	Project   string    `json:"project"`
	Cwd       string    `json:"cwd"`
	AgentKey  string    `json:"agentKey"`
	AgentID   string    `json:"agentId,omitempty"`
	Role      string    `json:"role"`
	Hook      string    `json:"hook"`
	State     State     `json:"state"`
	Tool      string    `json:"tool,omitempty"`
	Target    string    `json:"target,omitempty"`
	TicketKey string    `json:"ticketKey,omitempty"`
	Command   string    `json:"command,omitempty"` // ticket | implement | approve | review | ship | drop
	PlanKey   string    `json:"planKey,omitempty"` // ticket whose .claude/work/<KEY>/plan.md was just written
	Attention bool      `json:"attention"`         // needs the user (permission prompt, waiting for input)
}

// hookInput holds the fields office-emit.sh sends (code content already stripped, long strings cut).
type hookInput struct {
	HookEventName    string         `json:"hook_event_name"`
	SessionID        string         `json:"session_id"`
	Cwd              string         `json:"cwd"`
	PermissionMode   string         `json:"permission_mode"`
	TS               string         `json:"ts"`
	Project          string         `json:"project"`
	ToolName         string         `json:"tool_name"`
	ToolInput        map[string]any `json:"tool_input"`
	AgentID          string         `json:"agent_id"`
	AgentType        string         `json:"agent_type"`
	Prompt           string         `json:"prompt"`
	NotificationType string         `json:"notification_type"`
	Message          string         `json:"message"`
	// StopFailure: the turn ended on an API error.
	Error                any    `json:"error"`
	ErrorDetails         any    `json:"error_details"`
	LastAssistantMessage string `json:"last_assistant_message"`
}
