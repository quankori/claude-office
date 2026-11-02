package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"time"

	"aioffice/internal/event"
	"aioffice/internal/hub"
	"aioffice/internal/runner"
	"aioffice/internal/state"
)

// Runs: Claude Code started from the dashboard (the ticket box and its buttons), and clearing barns.

// A run has no terminal to fall back to, so its permission prompts wait longer for the dashboard.
const runPermissionWait = 30 * time.Minute

// Dismissals records the sessions the user cleared, so they stay cleared after a restart.
type Dismissals interface {
	Dismiss(ctx context.Context, ids []string, t time.Time) error
}

// Ask shows a run's permission prompt in the dashboard and waits for the answer (runner.Host).
func (s *Server) Ask(ctx context.Context, req runner.PermissionRequest) (bool, string) {
	now := s.opt.Now()
	target := req.Target
	if target == "" {
		target = req.Description
	}
	p := &pendingPermission{
		p: Permission{
			ID: newID(), SessionID: req.SessionID, AgentKey: req.SessionID + ":main", Role: event.RoleLead,
			Project: filepath.Base(s.opt.Workspace), Tool: req.Tool, Target: target, RunID: req.RunID,
			TicketKey: req.TicketKey, CreatedAt: now, ExpiresAt: now.Add(runPermissionWait),
		},
		decision: make(chan string, 1),
	}
	s.permMu.Lock()
	s.perms[p.p.ID] = p
	s.publishPermissions()
	s.permMu.Unlock()

	timer := time.NewTimer(runPermissionWait)
	defer timer.Stop()
	decision := "timeout"
	select {
	case d := <-p.decision:
		decision = d
	case <-timer.C:
	case <-ctx.Done():
		decision = "gone"
	}
	s.permMu.Lock()
	if _, ok := s.perms[p.p.ID]; ok {
		delete(s.perms, p.p.ID)
		s.publishPermissions()
	}
	s.permMu.Unlock()

	switch decision {
	case "allow":
		return true, ""
	case "deny":
		return false, "The user denied this in the AI Office dashboard."
	case "timeout":
		return false, "No answer in the AI Office dashboard within 30 minutes."
	}
	return false, "The run was stopped."
}

// RunChanged sends a run's new status to every dashboard (runner.Host).
func (s *Server) RunChanged(run runner.Run) {
	s.publish("run", map[string]any{"run": run})
}

// RunLog sends new log lines of a run to every dashboard (runner.Host).
func (s *Server) RunLog(runID string, lines []runner.LogLine) {
	s.publish("runlog", map[string]any{"runId": runID, "lines": lines})
}

func (s *Server) publish(name string, v any) {
	frame, err := hub.Frame(name, v)
	if err != nil {
		s.opt.Log.Error("cannot publish", "frame", name, "err", err)
		return
	}
	s.opt.Hub.Publish(frame)
}

func (s *Server) runs() []runner.Run {
	if s.opt.Runner == nil {
		return []runner.Run{}
	}
	return s.opt.Runner.List()
}

func runError(w http.ResponseWriter, err error) {
	code := http.StatusInternalServerError
	switch {
	case errors.Is(err, runner.ErrBusy):
		code = http.StatusConflict
	case errors.Is(err, runner.ErrInvalid):
		code = http.StatusBadRequest
	case errors.Is(err, runner.ErrNotFound):
		code = http.StatusNotFound
	case errors.Is(err, runner.ErrDisabled):
		code = http.StatusServiceUnavailable
	}
	http.Error(w, err.Error(), code)
}

func (s *Server) runnerOrError(w http.ResponseWriter) *runner.Runner {
	if s.opt.Runner == nil {
		http.Error(w, runner.ErrDisabled.Error(), http.StatusServiceUnavailable)
	}
	return s.opt.Runner
}

// startRun starts "/<command> <KEY> [notes]" in the workspace (the ticket box and its buttons). Instead of a key,
// "/ticket" may get a task description: it becomes a local task (documents/TASK-<time>/task.md), no Jira needed.
func (s *Server) startRun(w http.ResponseWriter, r *http.Request) {
	if !s.userAction(w, r) {
		return
	}
	rn := s.runnerOrError(w)
	if rn == nil {
		return
	}
	var in struct {
		Command   string `json:"command"`
		TicketKey string `json:"ticketKey"`
		Notes     string `json:"notes"`
		Task      string `json:"task"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&in); err != nil {
		http.Error(w, "invalid body", http.StatusBadRequest)
		return
	}
	if in.Task != "" {
		s.startTask(w, r, rn, in.Command, in.TicketKey, in.Task)
		return
	}
	run, err := rn.Start(in.Command, in.TicketKey, in.Notes)
	if err != nil {
		runError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, run)
}

// startTask writes a new local task and runs "/ticket TASK-<time>" for it.
func (s *Server) startTask(w http.ResponseWriter, r *http.Request, rn *runner.Runner, command, key, text string) {
	if command != "ticket" || key != "" || s.opt.Workspace == "" {
		runError(w, runner.ErrInvalid)
		return
	}
	if !rn.Info().Enabled {
		runError(w, runner.ErrDisabled)
		return
	}
	if open := s.openTicket(); open != "" {
		http.Error(w, "one ticket at a time: "+open+" is still open; ship it or drop it first", http.StatusConflict)
		return
	}
	key, err := state.CreateTaskFile(s.opt.Workspace, text, approverName(r.Context(), s.opt.Workspace), "AI Office dashboard", s.opt.Now())
	if err != nil {
		code := http.StatusInternalServerError
		if errors.Is(err, state.ErrBadTask) {
			code = http.StatusBadRequest
		}
		http.Error(w, err.Error(), code)
		return
	}
	run, err := rn.Start(command, key, "")
	if err != nil {
		_ = state.RemoveTaskFolder(s.opt.Workspace, key)
		runError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, run)
}

// replyRun sends the user's answer to a run whose turn ended.
func (s *Server) replyRun(w http.ResponseWriter, r *http.Request) {
	if !s.userAction(w, r) {
		return
	}
	rn := s.runnerOrError(w)
	if rn == nil {
		return
	}
	var in struct {
		Text string `json:"text"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&in); err != nil {
		http.Error(w, "invalid body", http.StatusBadRequest)
		return
	}
	run, err := rn.Reply(r.PathValue("id"), in.Text)
	if err != nil {
		runError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, run)
}

func (s *Server) stopRun(w http.ResponseWriter, r *http.Request) {
	if !s.userAction(w, r) {
		return
	}
	rn := s.runnerOrError(w)
	if rn == nil {
		return
	}
	if err := rn.Stop(r.PathValue("id")); err != nil {
		runError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) getRunLog(w http.ResponseWriter, r *http.Request) {
	rn := s.runnerOrError(w)
	if rn == nil {
		return
	}
	run, lines, ok := rn.Get(r.PathValue("id"))
	if !ok {
		runError(w, runner.ErrNotFound)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"run": run, "lines": lines})
}

// dismissSessions clears barns from the farm (sessions that are done or abandoned). A session whose run is still
// in progress is kept: stop the run first.
func (s *Server) dismissSessions(w http.ResponseWriter, r *http.Request) {
	if !s.userAction(w, r) {
		return
	}
	var in struct {
		IDs []string `json:"ids"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&in); err != nil || len(in.IDs) == 0 || len(in.IDs) > 100 {
		http.Error(w, "ids must list 1 to 100 sessions", http.StatusBadRequest)
		return
	}
	busy, idle := []string{}, []string{}
	all := state.Purged{AgentKeys: []string{}, SessionIDs: []string{}}
	s.mu.Lock()
	for _, id := range in.IDs {
		if s.opt.Runner != nil && s.opt.Runner.Running(id) {
			busy = append(busy, id)
			continue
		}
		idle = append(idle, id)
		p := s.opt.Office.Remove(id, time.Time{})
		all.AgentKeys = append(all.AgentKeys, p.AgentKeys...)
		all.SessionIDs = append(all.SessionIDs, p.SessionIDs...)
	}
	if !all.Empty() {
		if frame, err := hub.Frame("purge", all); err == nil {
			s.opt.Hub.Publish(frame)
		}
	}
	s.mu.Unlock()

	if s.opt.Runner != nil {
		for _, id := range idle {
			s.opt.Runner.Forget(id) // also runs whose session never reached the farm
		}
		s.publish("runs", map[string]any{"runs": s.runs()})
	}
	if s.opt.Dismissals != nil && len(all.SessionIDs) > 0 {
		if err := s.opt.Dismissals.Dismiss(r.Context(), all.SessionIDs, s.opt.Now()); err != nil {
			s.opt.Log.Warn("cannot record cleared sessions", "err", err)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"removed": all.SessionIDs, "busy": busy})
}
