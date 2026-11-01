package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"aioffice/internal/event"
	"aioffice/internal/hub"
	"aioffice/internal/runner"
	"aioffice/internal/state"
)

// Things the user decides in the dashboard: Claude Code permission prompts (relayed by the
// .claude/hooks/permission-relay.sh hook, which waits for the answer) and plans awaiting approval.

const (
	defaultPermissionWait = 60 * time.Second
	maxPermissionWait     = 5 * time.Minute
)

// Permission is a Claude Code permission prompt waiting for an answer.
type Permission struct {
	ID        string    `json:"id"`
	SessionID string    `json:"sessionId"`
	AgentKey  string    `json:"agentKey"`
	Role      string    `json:"role"`
	Project   string    `json:"project"`
	Tool      string    `json:"tool"`
	Target    string    `json:"target"`
	RunID     string    `json:"runId,omitempty"`     // asked by a run started in the dashboard: no terminal fallback
	TicketKey string    `json:"ticketKey,omitempty"` // the run's ticket
	CreatedAt time.Time `json:"createdAt"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type pendingPermission struct {
	p        Permission
	decision chan string // receives "allow" or "deny" once
}

type stateWithPermissions struct {
	state.Snapshot
	Permissions []Permission `json:"permissions"`
	Runs        []runner.Run `json:"runs"`
	Runner      runner.Info  `json:"runner"`
}

// userAction lets a request through only when it comes from the dashboard page: it must carry the
// X-AI-Office header (a page on another site cannot send a custom header without a CORS preflight, which this
// server never answers) and its Origin, when the browser sends one, must be an allowed or loopback origin.
func (s *Server) userAction(w http.ResponseWriter, r *http.Request) bool {
	if r.Header.Get("X-AI-Office") != "1" {
		http.Error(w, "missing X-AI-Office header", http.StatusForbidden)
		return false
	}
	if o := r.Header.Get("Origin"); o != "" && !s.origins[o] && !loopbackOrigin(o) {
		http.Error(w, "origin not allowed", http.StatusForbidden)
		return false
	}
	return true
}

func loopbackOrigin(origin string) bool {
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	host := u.Hostname()
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func newID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *Server) permissionList() []Permission {
	out := make([]Permission, 0, len(s.perms))
	for _, p := range s.perms {
		out = append(out, p.p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.Before(out[j].CreatedAt) })
	return out
}

// publishPermissions sends the pending list to every dashboard; call with permMu held.
func (s *Server) publishPermissions() {
	frame, err := hub.Frame("permissions", map[string]any{"permissions": s.permissionList()})
	if err != nil {
		s.opt.Log.Error("cannot publish permissions", "err", err)
		return
	}
	s.opt.Hub.Publish(frame)
}

// postPermission is called by the relay hook with the PermissionRequest hook input. ?wait=<seconds> sets how
// long the dashboard may answer before the prompt falls back to the terminal.
func (s *Server) postPermission(w http.ResponseWriter, r *http.Request) {
	if o := r.Header.Get("Origin"); o != "" && !s.origins[o] {
		http.Error(w, "origin not allowed", http.StatusForbidden)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		http.Error(w, "cannot read body", http.StatusBadRequest)
		return
	}
	now := s.opt.Now()
	ev, err := event.Normalize(body, now)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	wait := time.Duration(parseInt(r.URL.Query().Get("wait"), int64(defaultPermissionWait/time.Second))) * time.Second
	if wait <= 0 || wait > maxPermissionWait {
		wait = defaultPermissionWait
	}
	p := &pendingPermission{
		p: Permission{
			ID: newID(), SessionID: ev.SessionID, AgentKey: ev.AgentKey, Role: ev.Role, Project: ev.Project,
			Tool: ev.Tool, Target: ev.Target, CreatedAt: now, ExpiresAt: now.Add(wait),
		},
		decision: make(chan string, 1),
	}
	s.permMu.Lock()
	s.perms[p.p.ID] = p
	s.publishPermissions()
	s.permMu.Unlock()
	writeJSON(w, http.StatusCreated, map[string]any{"id": p.p.ID, "expiresAt": p.p.ExpiresAt})
}

// waitPermission blocks until the user answers in the dashboard or the request expires.
func (s *Server) waitPermission(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	s.permMu.Lock()
	p := s.perms[id]
	s.permMu.Unlock()
	if p == nil {
		http.Error(w, "unknown permission request", http.StatusNotFound)
		return
	}
	timer := time.NewTimer(max(p.p.ExpiresAt.Sub(s.opt.Now()), 0))
	defer timer.Stop()

	decision := "timeout"
	select {
	case d := <-p.decision:
		decision = d
	case <-timer.C:
	case <-r.Context().Done():
		decision = "gone"
	}
	s.permMu.Lock()
	if _, ok := s.perms[id]; ok {
		delete(s.perms, id)
		s.publishPermissions()
	}
	s.permMu.Unlock()
	if decision != "gone" {
		writeJSON(w, http.StatusOK, map[string]string{"decision": decision})
	}
}

// decidePermission records the user's answer from the dashboard.
func (s *Server) decidePermission(w http.ResponseWriter, r *http.Request) {
	if !s.userAction(w, r) {
		return
	}
	var in struct {
		Decision string `json:"decision"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&in); err != nil || (in.Decision != "allow" && in.Decision != "deny") {
		http.Error(w, `decision must be "allow" or "deny"`, http.StatusBadRequest)
		return
	}
	id := r.PathValue("id")
	s.permMu.Lock()
	p := s.perms[id]
	if p != nil {
		delete(s.perms, id)
		s.publishPermissions()
	}
	s.permMu.Unlock()
	if p == nil {
		http.Error(w, "this request was already answered or expired", http.StatusGone)
		return
	}
	p.decision <- in.Decision
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) planTarget(w http.ResponseWriter, cwd string) (project string, ok bool) {
	if cwd != "" && cwd == s.opt.Workspace {
		return filepath.Base(cwd), true
	}
	project, known := s.opt.Office.ProjectForCwd(cwd)
	if !known {
		http.Error(w, "no session works in this folder", http.StatusNotFound)
		return "", false
	}
	return project, true
}

// getPlan returns the plan text so the user can read it before approving.
func (s *Server) getPlan(w http.ResponseWriter, r *http.Request) {
	cwd, key := r.URL.Query().Get("cwd"), r.URL.Query().Get("key")
	if _, ok := s.planTarget(w, cwd); !ok {
		return
	}
	text, err := state.ReadPlanFile(cwd, key)
	if err != nil {
		code := http.StatusInternalServerError
		if errors.Is(err, state.ErrBadPlanPath) {
			code = http.StatusBadRequest
		} else if errors.Is(err, os.ErrNotExist) {
			code = http.StatusNotFound
		}
		http.Error(w, err.Error(), code)
		return
	}
	status, _ := state.ReadPlanStatusFile(cwd, key)
	writeJSON(w, http.StatusOK, map[string]string{"ticketKey": key, "status": status, "markdown": text})
}

// approvePlan approves a plan from the dashboard (like /approve without notes).
func (s *Server) approvePlan(w http.ResponseWriter, r *http.Request) {
	if !s.userAction(w, r) {
		return
	}
	var in struct {
		Cwd       string `json:"cwd"`
		TicketKey string `json:"ticketKey"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in); err != nil {
		http.Error(w, "invalid body", http.StatusBadRequest)
		return
	}
	project, ok := s.planTarget(w, in.Cwd)
	if !ok {
		return
	}
	now := s.opt.Now()
	if err := state.ApprovePlanFile(in.Cwd, in.TicketKey, approverName(r.Context(), in.Cwd), now); err != nil {
		code := http.StatusInternalServerError
		switch {
		case errors.Is(err, state.ErrPlanNotWaiting):
			code = http.StatusConflict
		case errors.Is(err, state.ErrBadPlanPath):
			code = http.StatusBadRequest
		case errors.Is(err, os.ErrNotExist):
			code = http.StatusNotFound
		}
		http.Error(w, err.Error(), code)
		return
	}
	s.mu.Lock()
	plans := s.opt.Office.SetPlanStatus(in.Cwd, project, in.TicketKey, state.PlanApproved, now)
	if frame, err := hub.Frame("plans", map[string]any{"plans": plans}); err == nil {
		s.opt.Hub.Publish(frame)
	}
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"plans": plans})
}

// approverName is the git user of the project, like /approve records.
func approverName(ctx context.Context, cwd string) string {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "git", "-C", cwd, "config", "user.name").Output()
	if name := strings.TrimSpace(string(out)); err == nil && name != "" {
		return name
	}
	if u := os.Getenv("USER"); u != "" {
		return u
	}
	return "dashboard user"
}
