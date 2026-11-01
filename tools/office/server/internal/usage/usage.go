// Package usage counts the tokens Claude Code spent per ticket, from the session transcripts it keeps in
// <claude dir>/projects/<workspace>/<session>.jsonl (subagents: <session>/subagents/agent-<id>.jsonl + .meta.json).
//
// A session's messages count for the ticket of the last ticket command typed in it (/ticket, /approve,
// /implement, /ship, /drop KEY); messages before any such command count for no ticket. A subagent counts for
// the ticket of the Agent call that started it. Once a ticket is closed (done.md / dropped.md), later messages
// of the same session stop counting for it. Each file is parsed once and cached until it changes.
package usage

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// closeGrace: messages up to this long after done.md / dropped.md still count (the final report).
const closeGrace = 15 * time.Minute

const maxLine = 16 << 20

// In the transcript a typed slash command is a user message like
// "<command-name>/ticket</command-name>\n<command-args>KAN-6</command-args>".
var commandRe = regexp.MustCompile(`<command-name>/(ticket|approve|implement|ship|drop)</command-name>(?:\s|\\n)*<command-args>(?:\s|\\n)*([A-Za-z][A-Za-z0-9]+-[0-9]+)`)

// Tokens is what the API reported for a set of model calls.
type Tokens struct {
	Input      int64 `json:"input"`      // fresh input tokens
	Output     int64 `json:"output"`     // output tokens
	CacheWrite int64 `json:"cacheWrite"` // input tokens written to the prompt cache
	CacheRead  int64 `json:"cacheRead"`  // input tokens read from the prompt cache (much cheaper)
	Calls      int   `json:"calls"`      // model calls
}

// Total is every token, cache reads included.
func (t Tokens) Total() int64 { return t.Input + t.Output + t.CacheWrite + t.CacheRead }

func (t *Tokens) add(o Tokens) {
	t.Input += o.Input
	t.Output += o.Output
	t.CacheWrite += o.CacheWrite
	t.CacheRead += o.CacheRead
	t.Calls += o.Calls
}

// Part is the tokens of one agent with one model.
type Part struct {
	Agent  string `json:"agent"` // "lead" or the subagent type
	Model  string `json:"model"`
	Tokens Tokens `json:"tokens"`
}

// Ticket is everything spent on one ticket.
type Ticket struct {
	Key      string `json:"key"`
	Tokens   Tokens `json:"tokens"`
	Total    int64  `json:"total"`
	Sessions int    `json:"sessions"`
	Parts    []Part `json:"parts"`
}

type record struct {
	ticket string // main transcript: known when parsed; subagents: resolved through toolUse
	agent  string
	model  string
	ts     time.Time
	tokens Tokens
}

type parsed struct {
	size    int64
	modTime time.Time
	records []record
	agents  map[string]string // Agent tool_use id -> ticket at that point (main transcripts)
	// subagents only
	toolUse string // the Agent call that started it
	spawns  []string
}

// Counter reads and caches transcripts; safe for concurrent use.
type Counter struct {
	dir string // <claude dir>/projects/<workspace>

	mu    sync.Mutex
	cache map[string]*parsed
}

// ProjectDir is where Claude Code keeps the transcripts of sessions started in workspace.
func ProjectDir(claudeDir, workspace string) string {
	var b strings.Builder
	for _, r := range workspace {
		if r < 128 && (r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9') {
			b.WriteRune(r)
		} else {
			b.WriteByte('-')
		}
	}
	return filepath.Join(claudeDir, "projects", b.String())
}

// ClaudeDir is CLAUDE_CONFIG_DIR, or ~/.claude.
func ClaudeDir() string {
	if d := os.Getenv("CLAUDE_CONFIG_DIR"); d != "" {
		return d
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".claude")
}

// New counts the transcripts in dir (see ProjectDir).
func New(dir string) *Counter {
	return &Counter{dir: dir, cache: map[string]*parsed{}}
}

// Tickets returns the tokens per ticket key. closedAt holds when closed tickets were closed.
func (c *Counter) Tickets(closedAt map[string]time.Time) (map[string]*Ticket, error) {
	if c == nil || c.dir == "" {
		return map[string]*Ticket{}, nil
	}
	mains, err := filepath.Glob(filepath.Join(c.dir, "*.jsonl"))
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()

	seen := map[string]bool{}
	out := map[string]*Ticket{}
	parts := map[string]map[[2]string]*Tokens{}
	sessions := map[string]map[string]bool{}
	count := func(session string, r record) {
		if r.ticket == "" {
			return
		}
		if at, ok := closedAt[r.ticket]; ok && r.ts.After(at.Add(closeGrace)) {
			return
		}
		t := out[r.ticket]
		if t == nil {
			t = &Ticket{Key: r.ticket}
			out[r.ticket] = t
			parts[r.ticket] = map[[2]string]*Tokens{}
			sessions[r.ticket] = map[string]bool{}
		}
		t.Tokens.add(r.tokens)
		k := [2]string{r.agent, r.model}
		if parts[r.ticket][k] == nil {
			parts[r.ticket][k] = &Tokens{}
		}
		parts[r.ticket][k].add(r.tokens)
		sessions[r.ticket][session] = true
	}

	for _, main := range mains {
		session := strings.TrimSuffix(filepath.Base(main), ".jsonl")
		p, err := c.parse(main, false)
		if err != nil {
			continue
		}
		seen[main] = true
		for _, r := range p.records {
			count(session, r)
		}
		// Subagents: the ticket of the Agent call that started them (nested ones: of their parent subagent).
		subs, _ := filepath.Glob(filepath.Join(c.dir, session, "subagents", "agent-*.jsonl"))
		ticketOf := map[string]string{}
		for id, t := range p.agents {
			ticketOf[id] = t
		}
		var pending []*parsed
		for _, path := range subs {
			sp, err := c.parse(path, true)
			if err != nil {
				continue
			}
			seen[path] = true
			pending = append(pending, sp)
		}
		for round := 0; round < 4 && len(pending) > 0; round++ {
			var later []*parsed
			for _, sp := range pending {
				t, ok := ticketOf[sp.toolUse]
				if !ok {
					later = append(later, sp)
					continue
				}
				for _, id := range sp.spawns {
					ticketOf[id] = t
				}
				for _, r := range sp.records {
					r.ticket = t
					count(session, r)
				}
			}
			pending = later
		}
	}
	for path := range c.cache {
		if !seen[path] {
			delete(c.cache, path)
		}
	}

	for key, t := range out {
		t.Total = t.Tokens.Total()
		t.Sessions = len(sessions[key])
		for k, tok := range parts[key] {
			t.Parts = append(t.Parts, Part{Agent: k[0], Model: k[1], Tokens: *tok})
		}
		sort.Slice(t.Parts, func(i, j int) bool { return t.Parts[i].Tokens.Total() > t.Parts[j].Tokens.Total() })
	}
	return out, nil
}

// parse reads one transcript, or returns the cached result when the file did not change. Call with mu held.
func (c *Counter) parse(path string, sub bool) (*parsed, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if p := c.cache[path]; p != nil && p.size == info.Size() && p.modTime.Equal(info.ModTime()) {
		return p, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	p := &parsed{size: info.Size(), modTime: info.ModTime(), agents: map[string]string{}}
	agent := "lead"
	if sub {
		var meta struct {
			AgentType string `json:"agentType"`
			ToolUseID string `json:"toolUseId"`
		}
		b, err := os.ReadFile(strings.TrimSuffix(path, ".jsonl") + ".meta.json")
		if err != nil || json.Unmarshal(b, &meta) != nil || meta.ToolUseID == "" {
			return nil, errors.New("subagent without meta")
		}
		agent, p.toolUse = meta.AgentType, meta.ToolUseID
		if agent == "" {
			agent = "subagent"
		}
	}

	cur := ""
	seenMsg := map[string]bool{}
	br := bufio.NewReaderSize(f, 1<<20)
	for {
		line, err := readLine(br)
		if len(line) > 0 {
			switch {
			case !sub && bytes.Contains(line, []byte("<command-name>/")):
				if key := typedCommand(line); key != "" {
					cur = key
				}
			case bytes.Contains(line, []byte(`"usage"`)):
				r, id, spawns, ok := assistantRecord(line)
				if !ok {
					break
				}
				if !seenMsg[id] {
					seenMsg[id] = true
					r.ticket, r.agent = cur, agent
					p.records = append(p.records, r)
				}
				for _, s := range spawns {
					if sub {
						p.spawns = append(p.spawns, s)
					} else {
						p.agents[s] = cur
					}
				}
			}
		}
		if err != nil {
			break
		}
	}
	c.cache[path] = p
	return p, nil
}

// typedCommand returns the ticket key of a slash command the user typed (a user message whose content is text,
// not a tool result that happens to quote one).
func typedCommand(line []byte) string {
	var e struct {
		Type    string `json:"type"`
		Message struct {
			Content json.RawMessage `json:"content"`
		} `json:"message"`
	}
	if json.Unmarshal(line, &e) != nil || e.Type != "user" {
		return ""
	}
	var text string
	if json.Unmarshal(e.Message.Content, &text) != nil {
		return ""
	}
	if m := commandRe.FindStringSubmatch(text); m != nil {
		return strings.ToUpper(m[2])
	}
	return ""
}

// assistantRecord reads the usage of one assistant message line, its message id (a message is written once per
// content block) and the Agent calls it makes.
func assistantRecord(line []byte) (record, string, []string, bool) {
	var e struct {
		Type      string    `json:"type"`
		Timestamp time.Time `json:"timestamp"`
		RequestID string    `json:"requestId"`
		Message   struct {
			ID      string `json:"id"`
			Model   string `json:"model"`
			Content []struct {
				Type string `json:"type"`
				ID   string `json:"id"`
				Name string `json:"name"`
			} `json:"content"`
			Usage *struct {
				Input      int64 `json:"input_tokens"`
				Output     int64 `json:"output_tokens"`
				CacheWrite int64 `json:"cache_creation_input_tokens"`
				CacheRead  int64 `json:"cache_read_input_tokens"`
			} `json:"usage"`
		} `json:"message"`
	}
	if json.Unmarshal(line, &e) != nil || e.Type != "assistant" || e.Message.Usage == nil || e.Message.Model == "<synthetic>" {
		return record{}, "", nil, false
	}
	id := e.Message.ID
	if id == "" {
		id = e.RequestID
	}
	var spawns []string
	for _, b := range e.Message.Content {
		if b.Type == "tool_use" && (b.Name == "Agent" || b.Name == "Task") {
			spawns = append(spawns, b.ID)
		}
	}
	u := e.Message.Usage
	return record{
		model:  e.Message.Model,
		ts:     e.Timestamp,
		tokens: Tokens{Input: u.Input, Output: u.Output, CacheWrite: u.CacheWrite, CacheRead: u.CacheRead, Calls: 1},
	}, id, spawns, true
}

// readLine returns the next line; a line longer than maxLine (a big tool result) comes back empty.
func readLine(r *bufio.Reader) ([]byte, error) {
	var line []byte
	tooLong := false
	for {
		chunk, err := r.ReadSlice('\n')
		if !tooLong {
			if len(line)+len(chunk) > maxLine {
				tooLong, line = true, nil
			} else {
				line = append(line, chunk...)
			}
		}
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		if errors.Is(err, io.EOF) && len(line) == 0 && !tooLong {
			return nil, err
		}
		return bytes.TrimRight(line, "\r\n"), err
	}
}
