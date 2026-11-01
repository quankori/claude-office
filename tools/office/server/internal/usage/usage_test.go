package usage

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// marshal writes JSON like Claude Code does: "<" stays as is.
func marshal(v any) string {
	var b strings.Builder
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
	return strings.TrimSpace(b.String())
}

func user(text string) string {
	return marshal(map[string]any{"type": "user", "message": map[string]any{"role": "user", "content": text}})
}

func toolResult(text string) string {
	return marshal(map[string]any{"type": "user", "message": map[string]any{"role": "user",
		"content": []any{map[string]any{"type": "tool_result", "content": text}}}})
}

func assistant(id, model, ts string, in, out, cw, cr int64, blocks ...map[string]any) string {
	if len(blocks) == 0 {
		blocks = []map[string]any{{"type": "text", "text": "ok"}}
	}
	return marshal(map[string]any{"type": "assistant", "timestamp": ts, "message": map[string]any{
		"id": id, "model": model, "content": blocks,
		"usage": map[string]any{"input_tokens": in, "output_tokens": out, "cache_creation_input_tokens": cw, "cache_read_input_tokens": cr},
	}})
}

func write(t *testing.T, path string, lines ...string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestTicketsFromTranscripts(t *testing.T) {
	dir := t.TempDir()
	cmd := func(c, key string) string {
		return user("<command-message>" + c + "</command-message>\n<command-name>/" + c + "</command-name>\n<command-args>" + key + "</command-args>")
	}
	agentCall := map[string]any{"type": "tool_use", "id": "toolu_A", "name": "Agent", "input": map[string]any{"subagent_type": "ticket-analyst"}}
	write(t, filepath.Join(dir, "s1.jsonl"),
		user("hello"),
		assistant("m0", "claude-opus-5-5", "2026-11-01T10:00:00Z", 1, 1, 1, 1), // before any ticket command: not counted
		cmd("ticket", "abc-1"),
		assistant("m1", "claude-opus-5-5", "2026-11-01T10:01:00Z", 2, 100, 1000, 5000),
		assistant("m1", "claude-opus-5-5", "2026-11-01T10:01:00Z", 2, 100, 1000, 5000, agentCall), // same message, second block
		toolResult("<command-name>/ticket</command-name>\n<command-args>XYZ-9</command-args>"),    // quoted, not typed
		assistant("m2", "claude-opus-5-5", "2026-11-01T10:02:00Z", 3, 50, 0, 6000),
		cmd("implement", "ABC-2"),
		assistant("m3", "claude-opus-5-5", "2026-11-01T10:03:00Z", 1, 10, 0, 100),
		assistant("m4", "claude-opus-5-5", "2026-11-01T12:00:00Z", 1, 10, 0, 100), // ABC-2 closed at 11:00: not counted
	)
	sub := filepath.Join(dir, "s1", "subagents", "agent-x")
	write(t, sub+".jsonl",
		user("Write the plan"),
		assistant("s1", "claude-sonnet-5-5", "2026-11-01T10:01:30Z", 10, 200, 300, 400),
		assistant("s2", "claude-sonnet-5-5", "2026-11-01T10:01:40Z", 10, 200, 300, 400),
	)
	write(t, sub+".meta.json", `{"agentType":"ticket-analyst","toolUseId":"toolu_A"}`)

	c := New(dir)
	got, err := c.Tickets(map[string]time.Time{"ABC-2": time.Date(2026, 11, 1, 11, 0, 0, 0, time.UTC)})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 {
		t.Fatalf("tickets: %+v", got)
	}
	a := got["ABC-1"]
	if a.Tokens != (Tokens{Input: 25, Output: 550, CacheWrite: 1600, CacheRead: 11800, Calls: 4}) || a.Total != 13975 || a.Sessions != 1 {
		t.Fatalf("ABC-1: %+v", a)
	}
	if len(a.Parts) != 2 || a.Parts[0].Agent != "lead" || a.Parts[1].Agent != "ticket-analyst" || a.Parts[1].Model != "claude-sonnet-5-5" {
		t.Fatalf("ABC-1 parts: %+v", a.Parts)
	}
	if b := got["ABC-2"]; b.Tokens.Calls != 1 || b.Total != 111 {
		t.Fatalf("ABC-2: %+v", b)
	}

	// Cached: same answer without re-reading; a changed file is read again.
	again, _ := c.Tickets(nil)
	if again["ABC-2"].Tokens.Calls != 2 {
		t.Fatalf("without closedAt both ABC-2 messages count: %+v", again["ABC-2"])
	}
}

func TestProjectDir(t *testing.T) {
	if got := ProjectDir("/h/.claude", "/home/cory/sys-design"); got != "/h/.claude/projects/-home-cory-sys-design" {
		t.Fatalf("ProjectDir = %s", got)
	}
}
