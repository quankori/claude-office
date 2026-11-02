package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"aioffice/internal/state"
	"aioffice/internal/usage"
)

// Tickets of the workspace (.claude/work/<KEY>/), read-only: their documents and the code they changed, so the
// user can follow a ticket in the dashboard instead of the editor.

const (
	maxDocBytes   = 1 << 20
	maxPatchBytes = 3 << 20
	maxUntracked  = 200
	maxNewFile    = 256 << 10
	gitTimeout    = 15 * time.Second
)

// docOrder: the files of a ticket folder the dashboard shows, in the order of the flow.
var docOrder = []string{
	"ticket", "plan", "data-answers", "approval", "state", "test-plan", "test-report", "review", "summary",
	"jira-comment", "ship-log", "done", "dropped",
}

var (
	keyRe    = regexp.MustCompile(`^[A-Z][A-Z0-9]+-[0-9]+$`)
	shaRe    = regexp.MustCompile(`^[0-9a-f]{7,40}$`)
	branchRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]*$`)
)

// TicketInfo summarizes one ticket folder.
type TicketInfo struct {
	Key       string    `json:"key"`
	Title     string    `json:"title,omitempty"`  // local tasks: the first line of documents/<KEY>/task.md
	Status    string    `json:"status,omitempty"` // the plan's Status line, or DONE / DROPPED once closed
	Open      bool      `json:"open"`             // has ticket.md or plan.md, and neither done.md nor dropped.md
	Docs      []string  `json:"docs"`
	UpdatedAt time.Time `json:"updatedAt"`
	Tokens    int64     `json:"tokens"` // every token Claude Code spent on it (see internal/usage)

	closedAt time.Time // when done.md / dropped.md was written
}

func (s *Server) ticketDir(w http.ResponseWriter, key string) (string, bool) {
	if s.opt.Workspace == "" {
		http.Error(w, "no workspace configured", http.StatusServiceUnavailable)
		return "", false
	}
	if !keyRe.MatchString(key) {
		http.Error(w, "invalid ticket key", http.StatusBadRequest)
		return "", false
	}
	return filepath.Join(s.opt.Workspace, ".claude", "work", key), true
}

// ticketInfos reads every ticket folder of the workspace.
func (s *Server) ticketInfos() []TicketInfo {
	out := []TicketInfo{}
	if s.opt.Workspace == "" {
		return out
	}
	entries, _ := os.ReadDir(filepath.Join(s.opt.Workspace, ".claude", "work"))
	for _, e := range entries {
		if e.IsDir() && keyRe.MatchString(e.Name()) {
			out = append(out, s.ticketInfo(e.Name()))
		}
	}
	return out
}

// openTicket is the key of a ticket that is still open, or "" (one ticket at a time, like ticket-lock.sh).
func (s *Server) openTicket() string {
	for _, t := range s.ticketInfos() {
		if t.Open {
			return t.Key
		}
	}
	return ""
}

// getTickets lists the ticket folders: open ones first, then the most recently changed.
func (s *Server) getTickets(w http.ResponseWriter, _ *http.Request) {
	out := s.ticketInfos()
	open := ""
	if spent, err := s.ticketUsage(out); err == nil {
		for i := range out {
			if u := spent[out[i].Key]; u != nil {
				out[i].Tokens = u.Total
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Open != out[j].Open {
			return out[i].Open
		}
		return out[i].UpdatedAt.After(out[j].UpdatedAt)
	})
	if len(out) > 0 && out[0].Open {
		open = out[0].Key
	}
	if len(out) > 40 {
		out = out[:40]
	}
	writeJSON(w, http.StatusOK, map[string]any{"workspace": s.opt.Workspace, "open": open, "tickets": out})
}

func (s *Server) ticketInfo(key string) TicketInfo {
	dir := filepath.Join(s.opt.Workspace, ".claude", "work", key)
	t := TicketInfo{Key: key, Docs: []string{}}
	has := map[string]bool{}
	for _, name := range docOrder {
		info, err := os.Stat(filepath.Join(dir, name+".md"))
		if err != nil || info.IsDir() {
			continue
		}
		has[name] = true
		t.Docs = append(t.Docs, name)
		if name == "done" || name == "dropped" {
			t.closedAt = info.ModTime()
		}
		if info.ModTime().After(t.UpdatedAt) {
			t.UpdatedAt = info.ModTime().UTC()
		}
	}
	t.Status, _ = state.ReadPlanStatusFile(s.opt.Workspace, key)
	t.Title = state.ReadTaskTitle(s.opt.Workspace, key)
	t.Open = (has["ticket"] || has["plan"]) && !has["done"] && !has["dropped"]
	return t
}

func (s *Server) ticketUsage(tickets []TicketInfo) (map[string]*usage.Ticket, error) {
	closed := map[string]time.Time{}
	for _, t := range tickets {
		if !t.closedAt.IsZero() {
			closed[t.Key] = t.closedAt
		}
	}
	return s.opt.Usage.Tickets(closed)
}

// getTicketUsage returns the tokens a ticket used, per agent and model, and what its dashboard runs reported.
func (s *Server) getTicketUsage(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	if _, ok := s.ticketDir(w, key); !ok {
		return
	}
	spent, err := s.ticketUsage([]TicketInfo{s.ticketInfo(key)})
	if err != nil {
		http.Error(w, "cannot read the transcripts", http.StatusInternalServerError)
		return
	}
	t := spent[key]
	if t == nil {
		t = &usage.Ticket{Key: key, Parts: []usage.Part{}}
	}
	var cost float64
	for _, run := range s.runs() {
		if run.TicketKey == key {
			cost += run.CostUSD
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"usage": t, "runCostUsd": cost})
}

// getTicketDoc returns one Markdown file of a ticket folder (plan, review, test-report, ...).
func (s *Server) getTicketDoc(w http.ResponseWriter, r *http.Request) {
	dir, ok := s.ticketDir(w, r.PathValue("key"))
	if !ok {
		return
	}
	name := r.PathValue("name")
	known := false
	for _, n := range docOrder {
		known = known || n == name
	}
	if !known {
		http.Error(w, "unknown document", http.StatusNotFound)
		return
	}
	f, err := os.Open(filepath.Join(dir, name+".md"))
	if err != nil {
		code := http.StatusInternalServerError
		if errors.Is(err, os.ErrNotExist) {
			code = http.StatusNotFound
		}
		http.Error(w, "cannot read "+name+".md", code)
		return
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxDocBytes))
	if err != nil {
		http.Error(w, "cannot read "+name+".md", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"key": r.PathValue("key"), "name": name, "markdown": string(b)})
}

// RepoDiff is what a ticket changed in one git repo, as a unified diff.
type RepoDiff struct {
	Repo      string `json:"repo"`
	Branch    string `json:"branch"`
	Base      string `json:"base"`
	Current   string `json:"current"`
	Live      bool   `json:"live"` // the ticket branch is checked out: uncommitted and new files are included
	Patch     string `json:"patch"`
	Truncated bool   `json:"truncated,omitempty"`
	Error     string `json:"error,omitempty"`
}

// getTicketDiff shows the code a ticket changed: for every git repo of its state.md, the diff from the base SHA.
func (s *Server) getTicketDiff(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	dir, ok := s.ticketDir(w, key)
	if !ok {
		return
	}
	text, err := os.ReadFile(filepath.Join(dir, "state.md"))
	if err != nil {
		http.Error(w, "no state.md yet: the diff appears once /implement creates the branch", http.StatusNotFound)
		return
	}
	repos := []RepoDiff{}
	for _, row := range parseStateRepos(string(text)) {
		repos = append(repos, repoDiff(r.Context(), s.opt.Workspace, row))
	}
	writeJSON(w, http.StatusOK, map[string]any{"key": key, "repos": repos})
}

type stateRepo struct{ repo, base, branch string }

// parseStateRepos reads the "Git repo | … | Base SHA | Branch | …" table that /implement writes to state.md.
func parseStateRepos(md string) []stateRepo {
	var out []stateRepo
	var cols map[string]int
	for _, line := range strings.Split(md, "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "|") {
			if cols != nil && len(out) > 0 {
				break
			}
			continue
		}
		cells := strings.Split(strings.Trim(line, "|"), "|")
		for i := range cells {
			cells[i] = strings.TrimSpace(strings.Trim(strings.TrimSpace(cells[i]), "`*"))
		}
		if cols == nil {
			idx := map[string]int{}
			for i, c := range cells {
				idx[strings.ToLower(c)] = i
			}
			_, a := idx["git repo"]
			_, b := idx["base sha"]
			_, c := idx["branch"]
			if a && b && c {
				cols = idx
			}
			continue
		}
		if strings.Trim(strings.Join(cells, ""), "-: ") == "" {
			continue // the |---|---| line
		}
		field := func(name string) string {
			i := cols[name]
			if i >= len(cells) {
				return ""
			}
			f := strings.Fields(strings.Trim(cells[i], "`"))
			if len(f) == 0 {
				return ""
			}
			return strings.Trim(f[0], "`")
		}
		if repo := field("git repo"); repo != "" {
			out = append(out, stateRepo{repo: repo, base: strings.ToLower(field("base sha")), branch: field("branch")})
		}
	}
	return out
}

func repoDiff(ctx context.Context, ws string, row stateRepo) RepoDiff {
	d := RepoDiff{Repo: row.repo, Branch: row.branch, Base: row.base}
	rel := filepath.Clean(filepath.FromSlash(row.repo))
	if filepath.IsAbs(rel) || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		d.Error = "the repo path is outside the workspace"
		return d
	}
	dir := filepath.Join(ws, rel)
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		d.Error = "the repo folder does not exist"
		return d
	}
	if !shaRe.MatchString(row.base) {
		d.Error = "state.md has no valid base SHA for this repo"
		return d
	}
	if row.branch != "" && !branchRe.MatchString(row.branch) {
		d.Error = "state.md has an invalid branch name"
		return d
	}
	ctx, cancel := context.WithTimeout(ctx, gitTimeout)
	defer cancel()

	current, _, err := git(ctx, dir, 4096, "branch", "--show-current")
	if err != nil {
		d.Error = "not a git repo: " + err.Error()
		return d
	}
	d.Current = strings.TrimSpace(current)
	args := []string{"diff", "--no-ext-diff", "--no-textconv", "--no-color", "-M", row.base}
	d.Live = row.branch == "" || d.Current == row.branch
	if !d.Live {
		args = append(args, row.branch) // another branch is checked out: show what the ticket branch committed
	}
	patch, truncated, err := git(ctx, dir, maxPatchBytes, append(args, "--")...)
	if err != nil {
		d.Error = err.Error()
		return d
	}
	var b strings.Builder
	b.WriteString(patch)
	if d.Live && !truncated {
		truncated = appendUntracked(ctx, dir, &b)
	}
	d.Patch, d.Truncated = b.String(), truncated
	return d
}

// appendUntracked adds new files git does not track yet as "new file" diffs; it reports whether it had to stop.
func appendUntracked(ctx context.Context, dir string, b *strings.Builder) bool {
	list, _, err := git(ctx, dir, 1<<20, "ls-files", "--others", "--exclude-standard", "-z")
	if err != nil {
		return false
	}
	names := strings.Split(strings.TrimRight(list, "\x00"), "\x00")
	for i, name := range names {
		if name == "" || strings.HasPrefix(name, "../") || filepath.IsAbs(name) {
			continue
		}
		if i >= maxUntracked || b.Len() > maxPatchBytes {
			return true
		}
		fmt.Fprintf(b, "diff --git a/%s b/%s\nnew file mode 100644\n", name, name)
		data, err := readSmallFile(filepath.Join(dir, filepath.FromSlash(name)))
		if err != nil || bytes.IndexByte(data[:min(len(data), 8000)], 0) >= 0 {
			fmt.Fprintf(b, "Binary files /dev/null and b/%s differ\n", name)
			continue
		}
		if len(data) == 0 {
			continue
		}
		text := string(data)
		noEOL := !strings.HasSuffix(text, "\n")
		lines := strings.Split(strings.TrimSuffix(text, "\n"), "\n")
		fmt.Fprintf(b, "--- /dev/null\n+++ b/%s\n@@ -0,0 +1,%d @@\n", name, len(lines))
		for _, l := range lines {
			b.WriteString("+" + l + "\n")
		}
		if noEOL {
			b.WriteString("\\ No newline at end of file\n")
		}
	}
	return false
}

func readSmallFile(p string) ([]byte, error) {
	info, err := os.Lstat(p)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > maxNewFile {
		return nil, errors.New("not shown")
	}
	return os.ReadFile(p)
}

// git runs a read-only git command in dir and returns at most limit bytes of its output. Repo config cannot run
// programs here: no external diff or textconv, no fsmonitor, and no optional index writes.
func git(ctx context.Context, dir string, limit int, args ...string) (string, bool, error) {
	full := append([]string{"-C", dir, "-c", "core.fsmonitor=false", "-c", "core.quotepath=off"}, args...)
	cmd := exec.CommandContext(ctx, "git", full...)
	cmd.Env = append(os.Environ(), "GIT_OPTIONAL_LOCKS=0", "GIT_TERMINAL_PROMPT=0", "GIT_PAGER=cat")
	out := &capped{max: limit}
	var stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = out, &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = err.Error()
		}
		return "", false, errors.New("git " + args[0] + ": " + cutString(msg, 300))
	}
	return out.buf.String(), out.over, nil
}

type capped struct {
	buf  bytes.Buffer
	max  int
	over bool
}

func (c *capped) Write(p []byte) (int, error) {
	room := c.max - c.buf.Len()
	if room > 0 {
		c.buf.Write(p[:min(len(p), room)])
	}
	if len(p) > room {
		c.over = true
	}
	return len(p), nil
}

func cutString(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
