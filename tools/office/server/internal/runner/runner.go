// Package runner starts Claude Code headless (claude -p, stream-json in and out) for the ticket commands the user
// starts in the dashboard (/ticket, /approve, /implement, /ship, /drop), relays its permission prompts to the
// dashboard, and keeps a short log of what it says and does. One process per turn: a reply resumes the session.
package runner

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"aioffice/internal/event"
)

// Status of a run.
type Status string

const (
	StatusRunning  Status = "running"  // a turn is in progress
	StatusFinished Status = "finished" // the last turn ended normally; the user can reply
	StatusFailed   Status = "failed"   // the last turn ended with an error
	StatusBlocked  Status = "blocked"  // a hook refused the prompt (for example one ticket at a time)
	StatusStopped  Status = "stopped"  // the user stopped it
)

const (
	maxLogLines = 1500
	maxLogText  = 20_000
	maxLine     = 8 << 20 // stream-json lines longer than this (big tool results) are skipped
	maxRuns     = 30
	maxStderr   = 30

	headlessNote = "You run headless from the AI Office dashboard: the user reads your messages there and has no " +
		"terminal. Permission prompts are answered in the dashboard. When you need a decision from the user, ask it " +
		"plainly at the end of your final message and stop; the user answers with a new message."
)

// Commands the dashboard may start, each followed by a ticket key.
var commands = map[string]bool{"ticket": true, "approve": true, "implement": true, "ship": true, "drop": true}

var (
	ticketKeyRe = regexp.MustCompile(`^[A-Z][A-Z0-9]+-[0-9]+$`)

	ErrBusy     = errors.New("another run is still in progress; wait for it or stop it")
	ErrInvalid  = errors.New("invalid command, ticket key or text")
	ErrNotFound = errors.New("unknown run")
	ErrDisabled = errors.New("starting Claude Code from the dashboard is not available")
)

// Run is one conversation started from the dashboard (one Claude Code session, one or more turns).
type Run struct {
	ID        string     `json:"id"`
	SessionID string     `json:"sessionId"`
	Command   string     `json:"command"` // ticket | approve | implement | ship | drop
	TicketKey string     `json:"ticketKey"`
	Prompt    string     `json:"prompt"` // the last message sent
	Cwd       string     `json:"cwd"`
	Status    Status     `json:"status"`
	Turns     int        `json:"turns"`
	Waiting   int        `json:"waiting"` // permission prompts waiting for the user
	StartedAt time.Time  `json:"startedAt"`
	UpdatedAt time.Time  `json:"updatedAt"`
	EndedAt   *time.Time `json:"endedAt,omitempty"`
	Result    string     `json:"result,omitempty"` // the final message of the last turn (Markdown)
	Error     string     `json:"error,omitempty"`
	CostUSD   float64    `json:"costUsd"`
}

// LogLine is one entry of a run's log.
type LogLine struct {
	Seq  int       `json:"seq"`
	TS   time.Time `json:"ts"`
	Kind string    `json:"kind"` // user | text | tool | result | error | info
	Text string    `json:"text"`
}

// PermissionRequest is a tool call Claude Code wants the user to allow.
type PermissionRequest struct {
	RunID       string
	SessionID   string
	TicketKey   string
	Tool        string
	Target      string
	Description string
}

// Host answers permission prompts and receives updates; the API server implements it.
type Host interface {
	// Ask blocks until the user allows or denies the request, or ctx ends (deny).
	Ask(ctx context.Context, req PermissionRequest) (allow bool, message string)
	RunChanged(run Run)
	RunLog(runID string, lines []LogLine)
}

// Config configures a Runner.
type Config struct {
	Bin       string // the claude executable
	Workspace string // folder the runs start in (it holds .claude/commands)
	Problem   string // why runs are disabled, when Bin or Workspace could not be found
	// PermissionMode for Claude Code: "acceptEdits" (file edits in the workspace do not ask; guard-edit.sh still
	// asks for the guard rails) or "default" (every edit asks). Empty = "default".
	PermissionMode string
	Now            func() time.Time
	Log            *slog.Logger
}

// Info describes the runner for the dashboard.
type Info struct {
	Enabled        bool   `json:"enabled"`
	PermissionMode string `json:"permissionMode,omitempty"`
	Bin            string `json:"bin,omitempty"`
	Workspace      string `json:"workspace,omitempty"`
	Problem        string `json:"problem,omitempty"`
}

type runState struct {
	run      Run
	log      []LogLine
	logSeq   int
	cancel   context.CancelFunc // set while a turn's process is alive
	stopping bool
}

// Runner starts and tracks runs; safe for concurrent use.
type Runner struct {
	cfg  Config
	host Host

	mu    sync.Mutex
	runs  map[string]*runState
	order []string // oldest first
	wg    sync.WaitGroup
}

// New creates a Runner. Attach a Host before starting runs.
func New(cfg Config) *Runner {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Log == nil {
		cfg.Log = slog.Default()
	}
	return &Runner{cfg: cfg, runs: map[string]*runState{}}
}

// Attach sets the host that answers permission prompts and receives updates.
func (r *Runner) Attach(h Host) { r.host = h }

// Info reports whether runs can start and with which executable.
func (r *Runner) Info() Info {
	if r == nil {
		return Info{Problem: ErrDisabled.Error()}
	}
	return Info{
		Enabled: r.cfg.Problem == "" && r.cfg.Bin != "", PermissionMode: r.permissionMode(),
		Bin: r.cfg.Bin, Workspace: r.cfg.Workspace, Problem: r.cfg.Problem,
	}
}

// Workspace is the folder runs start in.
func (r *Runner) Workspace() string { return r.cfg.Workspace }

// List returns every run, oldest first.
func (r *Runner) List() []Run {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]Run, 0, len(r.order))
	for _, id := range r.order {
		out = append(out, r.runs[id].run)
	}
	return out
}

// Get returns a run and its log.
func (r *Runner) Get(id string) (Run, []LogLine, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	rs := r.runs[id]
	if rs == nil {
		return Run{}, nil, false
	}
	return rs.run, append([]LogLine(nil), rs.log...), true
}

// Running reports whether a turn of a run in this session is in progress.
func (r *Runner) Running(sessionID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, rs := range r.runs {
		if rs.run.SessionID == sessionID && rs.run.Status == StatusRunning {
			return true
		}
	}
	return false
}

// Forget drops the runs of a session that are not running (the user cleared its barn).
func (r *Runner) Forget(sessionID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	kept := r.order[:0]
	for _, id := range r.order {
		if rs := r.runs[id]; rs.run.SessionID == sessionID && rs.run.Status != StatusRunning {
			delete(r.runs, id)
			continue
		}
		kept = append(kept, id)
	}
	r.order = kept
}

// Start begins a new conversation: "/<command> <KEY> [notes]".
func (r *Runner) Start(command, ticketKey, notes string) (Run, error) {
	if !r.Info().Enabled {
		return Run{}, fmt.Errorf("%w: %s", ErrDisabled, r.cfg.Problem)
	}
	ticketKey = strings.ToUpper(strings.TrimSpace(ticketKey))
	notes = strings.TrimSpace(notes)
	if !commands[command] || !ticketKeyRe.MatchString(ticketKey) || utf8.RuneCountInString(notes) > 4000 {
		return Run{}, ErrInvalid
	}
	if notes != "" && command != "approve" && command != "drop" {
		return Run{}, ErrInvalid
	}
	prompt := "/" + command + " " + ticketKey
	if notes != "" {
		prompt += " " + oneLine(notes)
	}

	now := r.cfg.Now()
	r.mu.Lock()
	if r.busyLocked() {
		r.mu.Unlock()
		return Run{}, ErrBusy
	}
	rs := &runState{run: Run{
		ID: newID(), SessionID: newUUID(), Command: command, TicketKey: ticketKey, Cwd: r.cfg.Workspace,
		StartedAt: now, UpdatedAt: now,
	}}
	r.runs[rs.run.ID] = rs
	r.order = append(r.order, rs.run.ID)
	r.trimLocked()
	run, err := r.beginTurnLocked(rs, prompt, false)
	r.mu.Unlock()
	return run, err
}

// Reply sends the user's answer to a run whose last turn ended: it resumes the same session.
func (r *Runner) Reply(id, text string) (Run, error) {
	if !r.Info().Enabled {
		return Run{}, ErrDisabled
	}
	text = strings.TrimSpace(text)
	if text == "" || utf8.RuneCountInString(text) > 8000 {
		return Run{}, ErrInvalid
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	rs := r.runs[id]
	if rs == nil {
		return Run{}, ErrNotFound
	}
	if r.busyLocked() {
		return Run{}, ErrBusy
	}
	return r.beginTurnLocked(rs, text, true)
}

// Stop kills the run's process, if a turn is in progress.
func (r *Runner) Stop(id string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	rs := r.runs[id]
	if rs == nil {
		return ErrNotFound
	}
	if rs.cancel != nil {
		rs.stopping = true
		rs.cancel()
	}
	return nil
}

// Shutdown stops every run and waits (until ctx ends) for the processes to exit.
func (r *Runner) Shutdown(ctx context.Context) {
	r.mu.Lock()
	for _, rs := range r.runs {
		if rs.cancel != nil {
			rs.stopping = true
			rs.cancel()
		}
	}
	r.mu.Unlock()
	done := make(chan struct{})
	go func() {
		r.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
	}
}

func (r *Runner) busyLocked() bool {
	for _, rs := range r.runs {
		if rs.run.Status == StatusRunning {
			return true
		}
	}
	return false
}

// trimLocked keeps at most maxRuns runs, dropping the oldest that are not running.
func (r *Runner) trimLocked() {
	for len(r.order) > maxRuns {
		dropped := false
		for i, id := range r.order {
			if r.runs[id].run.Status != StatusRunning {
				delete(r.runs, id)
				r.order = append(r.order[:i], r.order[i+1:]...)
				dropped = true
				break
			}
		}
		if !dropped {
			return
		}
	}
}

// args are the Claude Code flags of one turn.
func (r *Runner) args(sessionID string, resume bool) []string {
	args := []string{
		"-p", "--output-format", "stream-json", "--verbose", "--input-format", "stream-json",
		"--permission-prompt-tool", "stdio",
		"--permission-mode", r.permissionMode(),
		"--append-system-prompt", headlessNote,
		"--disallowedTools", "AskUserQuestion",
	}
	if resume {
		return append(args, "--resume", sessionID)
	}
	return append(args, "--session-id", sessionID)
}

// permissionMode allows only the two modes that keep every guard: never one that skips permission checks.
func (r *Runner) permissionMode() string {
	if r.cfg.PermissionMode == "acceptEdits" {
		return "acceptEdits"
	}
	return "default"
}

func (r *Runner) beginTurnLocked(rs *runState, prompt string, resume bool) (Run, error) {
	ctx, cancel := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, r.cfg.Bin, r.args(rs.run.SessionID, resume)...)
	cmd.Dir = r.cfg.Workspace
	cmd.Env = childEnv(rs.run.ID)
	setProcessGroup(cmd)
	cmd.Cancel = func() error { return terminate(cmd) }
	cmd.WaitDelay = 5 * time.Second

	stdin, err1 := cmd.StdinPipe()
	stdout, err2 := cmd.StdoutPipe()
	stderr, err3 := cmd.StderrPipe()
	if err := errors.Join(err1, err2, err3); err != nil {
		cancel()
		return rs.run, err
	}
	if err := cmd.Start(); err != nil {
		cancel()
		return rs.run, fmt.Errorf("cannot start %s: %w", r.cfg.Bin, err)
	}

	now := r.cfg.Now()
	rs.cancel, rs.stopping = cancel, false
	rs.run.Status, rs.run.Prompt, rs.run.Result, rs.run.Error = StatusRunning, prompt, "", ""
	rs.run.Turns++
	rs.run.Waiting = 0
	rs.run.UpdatedAt, rs.run.EndedAt = now, nil
	lines := []LogLine{r.appendLocked(rs, "user", prompt)}
	run := rs.run

	t := &turn{r: r, id: rs.run.ID, cmd: cmd, stdin: stdin, ctx: ctx, cancel: cancel, pending: map[string]context.CancelFunc{}}
	r.wg.Add(1)
	go t.run(stdout, stderr, prompt)

	go r.publish(run, lines)
	return run, nil
}

func (r *Runner) publish(run Run, lines []LogLine) {
	if r.host == nil {
		return
	}
	if len(lines) > 0 {
		r.host.RunLog(run.ID, lines)
	}
	r.host.RunChanged(run)
}

func (r *Runner) appendLocked(rs *runState, kind, text string) LogLine {
	rs.logSeq++
	line := LogLine{Seq: rs.logSeq, TS: r.cfg.Now(), Kind: kind, Text: cut(text, maxLogText)}
	rs.log = append(rs.log, line)
	if len(rs.log) > maxLogLines {
		rs.log = append(rs.log[:0:0], rs.log[len(rs.log)-maxLogLines:]...)
	}
	return line
}

// update changes the run under the lock, appends log lines and publishes the result.
func (r *Runner) update(id string, fn func(rs *runState) []LogLine) {
	r.mu.Lock()
	rs := r.runs[id]
	if rs == nil {
		r.mu.Unlock()
		return
	}
	lines := fn(rs)
	rs.run.UpdatedAt = r.cfg.Now()
	run := rs.run
	r.mu.Unlock()
	r.publish(run, lines)
}

// turn is one claude process.
type turn struct {
	r      *Runner
	id     string
	cmd    *exec.Cmd
	ctx    context.Context
	cancel context.CancelFunc
	stdin  io.WriteCloser

	wmu     sync.Mutex // serializes writes to stdin
	closed  bool
	pmu     sync.Mutex
	pending map[string]context.CancelFunc // permission prompts by request id

	result  *message
	blocked string // why a hook refused the prompt
	stderr  []string
}

// message is the part of a stream-json line the runner reads.
type message struct {
	Type            string  `json:"type"`
	Subtype         string  `json:"subtype"`
	ParentToolUseID *string `json:"parent_tool_use_id"`
	Message         struct {
		Content json.RawMessage `json:"content"`
	} `json:"message"`
	RequestID string `json:"request_id"`
	Request   struct {
		Subtype     string          `json:"subtype"`
		ToolName    string          `json:"tool_name"`
		Input       json.RawMessage `json:"input"`
		Description string          `json:"description"`
	} `json:"request"`
	Result       string   `json:"result"`
	IsError      bool     `json:"is_error"`
	TotalCostUSD float64  `json:"total_cost_usd"`
	Errors       []string `json:"errors"`
	// system messages: hook outcomes and warnings
	Content             string `json:"content"`
	Level               string `json:"level"`
	PromptSubmitOutcome *struct {
		Kind   string `json:"kind"`
		Reason string `json:"reason"`
	} `json:"prompt_submit_outcome"`
}

type block struct {
	Type  string          `json:"type"`
	Text  string          `json:"text"`
	Name  string          `json:"name"`
	Input json.RawMessage `json:"input"`
}

func (t *turn) run(stdout, stderr io.Reader, prompt string) {
	defer t.r.wg.Done()
	errDone := make(chan struct{})
	go func() {
		defer close(errDone)
		sc := bufio.NewScanner(stderr)
		sc.Buffer(make([]byte, 64<<10), 1<<20)
		for sc.Scan() {
			if line := strings.TrimSpace(sc.Text()); line != "" {
				t.stderr = append(t.stderr, cut(line, 500))
				if len(t.stderr) > maxStderr {
					t.stderr = t.stderr[1:]
				}
			}
		}
	}()

	t.write(map[string]any{"type": "control_request", "request_id": "init-" + newID(), "request": map[string]any{"subtype": "initialize", "hooks": nil}})
	t.write(map[string]any{
		"type": "user", "session_id": "", "parent_tool_use_id": nil,
		"message": map[string]any{"role": "user", "content": prompt},
	})

	br := bufio.NewReaderSize(stdout, 256<<10)
	for {
		line, err := readLine(br, maxLine)
		if len(line) > 0 {
			t.handle(line)
		}
		if err != nil {
			break
		}
	}
	t.closeStdin()
	t.cancelPending()
	<-errDone
	waitErr := t.cmd.Wait()
	t.finish(waitErr)
	t.cancel()
}

func (t *turn) handle(line []byte) {
	var m message
	if err := json.Unmarshal(line, &m); err != nil {
		return
	}
	switch m.Type {
	case "assistant":
		if m.ParentToolUseID != nil && *m.ParentToolUseID != "" {
			return // a subagent's own steps; the farm shows them
		}
		var blocks []block
		if json.Unmarshal(m.Message.Content, &blocks) != nil {
			return
		}
		var lines []LogLine
		t.r.update(t.id, func(rs *runState) []LogLine {
			for _, b := range blocks {
				switch b.Type {
				case "text":
					if s := strings.TrimSpace(b.Text); s != "" {
						lines = append(lines, t.r.appendLocked(rs, "text", s))
					}
				case "tool_use":
					lines = append(lines, t.r.appendLocked(rs, "tool", toolLine(b.Name, b.Input, rs.run.Cwd)))
				}
			}
			return lines
		})
	case "control_request":
		if m.Request.Subtype == "can_use_tool" {
			go t.ask(m)
			return
		}
		t.write(map[string]any{"type": "control_response", "response": map[string]any{
			"subtype": "error", "request_id": m.RequestID, "error": "not supported by the AI Office dashboard",
		}})
	case "control_cancel_request":
		t.pmu.Lock()
		if cancel := t.pending[m.RequestID]; cancel != nil {
			cancel()
		}
		t.pmu.Unlock()
	case "system":
		if o := m.PromptSubmitOutcome; o != nil && o.Kind == "blocked_by_hook" {
			t.blocked = strings.TrimSpace(o.Reason)
			if t.blocked == "" {
				t.blocked = "blocked by a hook"
			}
			return
		}
		if m.Subtype == "informational" && (m.Level == "warning" || m.Level == "error") && strings.TrimSpace(m.Content) != "" {
			t.r.update(t.id, func(rs *runState) []LogLine {
				return []LogLine{t.r.appendLocked(rs, "info", strings.TrimSpace(m.Content))}
			})
		}
	case "result":
		res := m
		t.result = &res
		t.closeStdin() // one turn per process: it exits after the result
	}
}

func (t *turn) ask(m message) {
	ctx, cancel := context.WithCancel(t.ctx)
	t.pmu.Lock()
	t.pending[m.RequestID] = cancel
	t.pmu.Unlock()
	defer func() {
		t.pmu.Lock()
		delete(t.pending, m.RequestID)
		t.pmu.Unlock()
		cancel()
	}()

	var input map[string]any
	_ = json.Unmarshal(m.Request.Input, &input)
	req := PermissionRequest{
		RunID: t.id, Tool: m.Request.ToolName, Description: m.Request.Description,
		Target: event.Target(m.Request.ToolName, input, t.r.cfg.Workspace),
	}
	t.r.update(t.id, func(rs *runState) []LogLine {
		rs.run.Waiting++
		req.SessionID, req.TicketKey = rs.run.SessionID, rs.run.TicketKey
		return nil
	})

	allow, msg := false, "No answer in the AI Office dashboard."
	if t.r.host != nil {
		allow, msg = t.r.host.Ask(ctx, req)
	}
	t.r.update(t.id, func(rs *runState) []LogLine {
		rs.run.Waiting = max(0, rs.run.Waiting-1)
		if !allow {
			return []LogLine{t.r.appendLocked(rs, "info", "Denied: "+toolLine(req.Tool, m.Request.Input, rs.run.Cwd))}
		}
		return nil
	})

	resp := map[string]any{"behavior": "deny", "message": msg}
	if allow {
		input := m.Request.Input
		if len(input) == 0 {
			input = json.RawMessage("{}")
		}
		resp = map[string]any{"behavior": "allow", "updatedInput": input}
	}
	t.write(map[string]any{"type": "control_response", "response": map[string]any{
		"subtype": "success", "request_id": m.RequestID, "response": resp,
	}})
}

func (t *turn) finish(waitErr error) {
	t.r.update(t.id, func(rs *runState) []LogLine {
		now := t.r.cfg.Now()
		rs.cancel = nil
		rs.run.EndedAt = &now
		rs.run.Waiting = 0
		var lines []LogLine
		res := t.result
		switch {
		case rs.stopping:
			rs.run.Status = StatusStopped
			lines = append(lines, t.r.appendLocked(rs, "info", "Stopped from the dashboard."))
		case t.blocked != "":
			rs.run.Status = StatusBlocked
			rs.run.Error = t.blocked
			lines = append(lines, t.r.appendLocked(rs, "error", "Blocked by a hook: "+t.blocked))
		case res != nil && !res.IsError && (res.Subtype == "" || res.Subtype == "success"):
			rs.run.Status = StatusFinished
		default:
			rs.run.Status = StatusFailed
			rs.run.Error = t.failure(waitErr)
		}
		if res != nil {
			rs.run.CostUSD += res.TotalCostUSD
			rs.run.Result = strings.TrimSpace(res.Result)
			if rs.run.Result != "" {
				kind := "result"
				if rs.run.Status == StatusFailed {
					kind = "error"
				}
				lines = append(lines, t.r.appendLocked(rs, kind, rs.run.Result))
			}
		}
		if rs.run.Status == StatusFailed && (res == nil || rs.run.Result == "") {
			lines = append(lines, t.r.appendLocked(rs, "error", rs.run.Error))
		}
		return lines
	})
}

// failure explains why a turn failed: the result's errors, the exit code, the last lines of stderr.
func (t *turn) failure(waitErr error) string {
	var parts []string
	if res := t.result; res != nil {
		if res.Subtype != "" && res.Subtype != "success" {
			parts = append(parts, res.Subtype)
		}
		parts = append(parts, res.Errors...)
		if len(parts) == 0 && res.Result != "" {
			parts = append(parts, cut(oneLine(res.Result), 300))
		}
	}
	if len(parts) == 0 {
		if waitErr != nil {
			parts = append(parts, "Claude Code exited: "+waitErr.Error())
		} else {
			parts = append(parts, "Claude Code exited without a result")
		}
		if n := len(t.stderr); n > 0 {
			parts = append(parts, strings.Join(t.stderr[max(0, n-3):], " | "))
		}
	}
	return cut(strings.Join(parts, ": "), 1000)
}

func (t *turn) write(v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	t.wmu.Lock()
	defer t.wmu.Unlock()
	if t.closed {
		return
	}
	_, _ = t.stdin.Write(append(b, '\n'))
}

func (t *turn) closeStdin() {
	t.wmu.Lock()
	defer t.wmu.Unlock()
	if !t.closed {
		t.closed = true
		_ = t.stdin.Close()
	}
}

func (t *turn) cancelPending() {
	t.pmu.Lock()
	defer t.pmu.Unlock()
	for _, cancel := range t.pending {
		cancel()
	}
}

// toolLine summarizes a tool call: "Bash: go test ./...", "Edit: internal/api/api.go".
func toolLine(name string, raw json.RawMessage, cwd string) string {
	var input map[string]any
	_ = json.Unmarshal(raw, &input)
	if target := event.Target(name, input, cwd); target != "" {
		return name + ": " + target
	}
	return name
}

// readLine returns the next line without its newline; a line longer than max is cut (and will not parse).
func readLine(r *bufio.Reader, max int) ([]byte, error) {
	var line []byte
	for {
		chunk, err := r.ReadSlice('\n')
		if len(line) < max {
			line = append(line, chunk[:min(len(chunk), max-len(line))]...)
		}
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		return bytes.TrimRight(line, "\r\n"), err
	}
}

// childEnv is the backend's environment for Claude Code, minus the markers of an enclosing Claude Code session,
// plus: the relay hook stays quiet (the runner answers the prompts), and the run id for the hooks.
func childEnv(runID string) []string {
	var env []string
	for _, kv := range os.Environ() {
		k, _, _ := strings.Cut(kv, "=")
		switch k {
		case "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "CLAUDE_OFFICE_REMOTE_APPROVE", "CLAUDE_OFFICE_RUN":
			continue
		}
		env = append(env, kv)
	}
	return append(env, "CLAUDE_OFFICE_REMOTE_APPROVE=0", "CLAUDE_OFFICE_RUN="+runID)
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%x", b)
}

func newUUID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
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
