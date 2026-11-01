package event

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

const maxTarget = 160

var (
	commandRe  = regexp.MustCompile(`(?i)^\s*/(ticket|implement|approve|review|ship|drop)\b\s*([a-z][a-z0-9]+-[0-9]+)?`)
	planPathRe = regexp.MustCompile(`(?:^|/)\.claude/work/([A-Z][A-Z0-9]+-[0-9]+)/(?:plan|approval|done|dropped)\.md$`)
)

// Normalize turns a hook JSON body into an Event. now is the receive time (used as TS).
func Normalize(data []byte, now time.Time) (Event, error) {
	var in hookInput
	if err := json.Unmarshal(data, &in); err != nil {
		return Event{}, fmt.Errorf("%w: %v", ErrInvalid, err)
	}
	if in.HookEventName == "" || in.SessionID == "" {
		return Event{}, fmt.Errorf("%w: missing hook_event_name or session_id", ErrInvalid)
	}

	ev := Event{
		TS:        now.UTC(),
		SessionID: in.SessionID,
		Cwd:       in.Cwd,
		Project:   projectName(in),
		Hook:      in.HookEventName,
	}
	if in.AgentID != "" {
		ev.AgentID = in.AgentID
		ev.AgentKey = in.SessionID + ":" + in.AgentID
		ev.Role = in.AgentType
		if ev.Role == "" {
			ev.Role = "subagent"
		}
	} else {
		ev.AgentKey = in.SessionID + ":main"
		ev.Role = RoleLead
	}

	switch in.HookEventName {
	case "SessionStart":
		ev.State = StateIdle
	case "SessionEnd":
		ev.State = StateEnded
	case "UserPromptSubmit":
		ev.State = StateThinking
		ev.Command, ev.TicketKey = ParseCommand(in.Prompt)
		ev.Target = cut(oneLine(firstLine(in.Prompt)), maxTarget)
	case "PreToolUse":
		ev.Tool = in.ToolName
		ev.State = ToolState(in.ToolName)
		ev.Target = Target(in.ToolName, in.ToolInput, in.Cwd)
	case "PostToolUse", "PostToolUseFailure":
		ev.Tool = in.ToolName
		ev.State = StateThinking
		ev.Target = Target(in.ToolName, in.ToolInput, in.Cwd)
		if isWriteTool(in.ToolName) {
			ev.PlanKey = PlanKeyFromPath(stringField(in.ToolInput, "file_path"))
		}
	case "PermissionRequest":
		ev.Tool = in.ToolName
		ev.Target = Target(in.ToolName, in.ToolInput, in.Cwd)
		ev.State = StateWaiting
		ev.Attention = true
	case "Notification":
		ev.Target = cut(oneLine(in.Message), maxTarget)
		if needsUser(in.NotificationType) {
			ev.State = StateWaiting
			ev.Attention = true
		}
	case "SubagentStart":
		ev.State = StateArriving
	case "SubagentStop", "Stop":
		ev.State = StateBreak
	case "StopFailure":
		ev.State = StateIdle
		ev.Target = cut(oneLine(failureText(in)), maxTarget)
	}
	return ev, nil
}

// failureText describes why a turn stopped on an API error (StopFailure): "rate_limit: …".
func failureText(in hookInput) string {
	text := fmt.Sprint(firstNonNil(in.Error, "error"))
	if d, ok := in.ErrorDetails.(string); ok && d != "" {
		text += ": " + d
	} else if in.LastAssistantMessage != "" {
		text += ": " + in.LastAssistantMessage
	}
	return text
}

func firstNonNil(v any, def string) any {
	if v == nil || v == "" {
		return def
	}
	return v
}

// ParseCommand extracts /ticket|/implement|/approve|/review|/ship|/drop and the ticket key at the start of a prompt.
func ParseCommand(prompt string) (command, ticketKey string) {
	m := commandRe.FindStringSubmatch(prompt)
	if m == nil {
		return "", ""
	}
	return strings.ToLower(m[1]), strings.ToUpper(m[2])
}

// PlanKeyFromPath returns the ticket key if path is .claude/work/<KEY>/{plan,approval,done,dropped}.md:
// writing one of them can change the ticket's status.
func PlanKeyFromPath(p string) string {
	m := planPathRe.FindStringSubmatch(filepath.ToSlash(p))
	if m == nil {
		return ""
	}
	return m[1]
}

// ToolState maps a tool name to a state/animation.
func ToolState(tool string) State {
	switch {
	case strings.HasPrefix(tool, "mcp__atlassian__"):
		return StateJira
	case strings.HasPrefix(tool, "mcp__db__"):
		return StateDB
	}
	switch tool {
	case "Read", "Grep", "Glob", "LS", "NotebookRead", "WebFetch", "WebSearch":
		return StateReading
	case "Edit", "Write", "MultiEdit", "NotebookEdit":
		return StateTyping
	case "Bash", "BashOutput", "KillShell":
		return StateTerminal
	case "Agent", "Task":
		return StateDelegating
	case "":
		return StateThinking
	}
	return StateWorking
}

// Target summarizes what a tool is working on: file, pattern, command, collection, issue...
func Target(tool string, in map[string]any, cwd string) string {
	if in == nil {
		return ""
	}
	s := func(k string) string { return stringField(in, k) }
	var t string
	switch {
	case strings.HasPrefix(tool, "mcp__db__"):
		t = strings.Trim(s("database")+"."+s("collection"), ".")
	case strings.HasPrefix(tool, "mcp__atlassian__"):
		t = firstNonEmpty(s("issueIdOrKey"), s("issueKey"), s("jql"), s("cql"), s("query"), s("pageId"), s("url"))
	}
	if t == "" {
		switch tool {
		case "Read", "Edit", "Write", "MultiEdit":
			t = relPath(cwd, s("file_path"))
		case "NotebookRead", "NotebookEdit":
			t = relPath(cwd, s("notebook_path"))
		case "Grep", "Glob":
			t = s("pattern")
			if p := s("path"); p != "" {
				t += " in " + relPath(cwd, p)
			}
		case "LS":
			t = relPath(cwd, s("path"))
		case "Bash":
			t = s("command")
		case "WebFetch":
			t = s("url")
		case "WebSearch":
			t = s("query")
		case "Agent", "Task":
			t = s("subagent_type")
			if d := s("description"); d != "" {
				if t != "" {
					t += ": "
				}
				t += d
			}
		default:
			t = firstNonEmpty(relPath(cwd, s("file_path")), s("command"), s("query"), s("sql"), s("pattern"), s("url"), s("path"))
		}
	}
	return cut(oneLine(t), maxTarget)
}

func projectName(in hookInput) string {
	if in.Project != "" {
		return in.Project
	}
	if in.Cwd != "" {
		return filepath.Base(in.Cwd)
	}
	return "unknown"
}

// needsUser: notification types that require the user to act. Older Claude Code versions send no type → treat as needed.
func needsUser(notificationType string) bool {
	switch notificationType {
	case "", "permission_prompt", "idle_prompt", "elicitation_dialog":
		return true
	}
	return false
}

func isWriteTool(tool string) bool {
	return tool == "Write" || tool == "Edit" || tool == "MultiEdit"
}

func stringField(m map[string]any, k string) string {
	v, _ := m[k].(string)
	return v
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

// relPath shortens an absolute path inside cwd into a relative one.
func relPath(cwd, p string) string {
	if p == "" || cwd == "" || !filepath.IsAbs(p) {
		return p
	}
	r, err := filepath.Rel(cwd, p)
	if err != nil || r == ".." || strings.HasPrefix(r, "../") {
		return p
	}
	return filepath.ToSlash(r)
}

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		return s[:i]
	}
	return s
}

func oneLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n]) + "…"
}
