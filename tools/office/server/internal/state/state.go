// Package state keeps the office state in memory: sessions (rooms), agents (characters), plans awaiting approval.
package state

import (
	"sort"
	"sync"
	"time"

	"aioffice/internal/event"
)

const (
	PlanWaiting  = "WAITING_APPROVAL"
	PlanApproved = "APPROVED"

	planMaxAge = 24 * time.Hour
)

// Agent is one character in a room.
type Agent struct {
	Key        string      `json:"key"`
	SessionID  string      `json:"sessionId"`
	AgentID    string      `json:"agentId,omitempty"`
	Role       string      `json:"role"`
	State      event.State `json:"state"`
	Tool       string      `json:"tool,omitempty"`
	Target     string      `json:"target,omitempty"`
	Attention  bool        `json:"attention"`
	FirstSeen  time.Time   `json:"firstSeen"`
	StateSince time.Time   `json:"stateSince"`
	LastSeen   time.Time   `json:"lastSeen"`
	Stale      bool        `json:"stale"`
}

// Session is one Claude Code session = one room.
type Session struct {
	ID          string    `json:"id"`
	Project     string    `json:"project"`
	Cwd         string    `json:"cwd"`
	TicketKey   string    `json:"ticketKey,omitempty"`
	LastCommand string    `json:"lastCommand,omitempty"`
	FirstSeen   time.Time `json:"firstSeen"`
	LastSeen    time.Time `json:"lastSeen"`
	Ended       bool      `json:"ended"`
	Error       string    `json:"error,omitempty"` // why the last turn stopped on an API error (StopFailure)
}

// Plan is the approval status of .claude/work/<KEY>/plan.md in a project.
type Plan struct {
	Cwd       string    `json:"cwd"`
	Project   string    `json:"project"`
	TicketKey string    `json:"ticketKey"`
	Status    string    `json:"status"`
	Source    string    `json:"source"` // file | inferred
	UpdatedAt time.Time `json:"updatedAt"`
}

// Snapshot is the whole state returned by GET /state.
type Snapshot struct {
	BootID       string    `json:"bootId"`
	Seq          int64     `json:"seq"`
	ServerTime   time.Time `json:"serverTime"`
	StaleAfterMs int64     `json:"staleAfterMs"`
	Sessions     []Session `json:"sessions"`
	Agents       []Agent   `json:"agents"`
	Plans        []Plan    `json:"plans"`
}

// Change is the part of the state changed by one event, sent over SSE.
type Change struct {
	Session      Session `json:"session"`
	Agent        Agent   `json:"agent"`
	Lead         *Agent  `json:"lead,omitempty"` // the Lead, created implicitly when the first event comes from a subagent
	PlansChanged bool    `json:"plansChanged"`
	Plans        []Plan  `json:"plans,omitempty"`
}

// Purged is what the janitor just removed.
type Purged struct {
	AgentKeys    []string `json:"agentKeys"`
	SessionIDs   []string `json:"sessionIds"`
	PlansChanged bool     `json:"plansChanged"`
	Plans        []Plan   `json:"plans,omitempty"`
}

// Empty reports whether nothing was removed.
func (p Purged) Empty() bool {
	return len(p.AgentKeys) == 0 && len(p.SessionIDs) == 0 && !p.PlansChanged
}

// Config configures an Office.
type Config struct {
	StaleAfter time.Duration // agents silent for longer are faded out
	PurgeAfter time.Duration // agents silent for longer are removed
	// ReadPlanStatus reads the "Status:" line of <cwd>/.claude/work/<KEY>/plan.md; nil = infer from events only.
	ReadPlanStatus func(cwd, ticketKey string) (string, bool)
}

// Office holds the state and is safe for concurrent use.
type Office struct {
	mu       sync.Mutex
	cfg      Config
	sessions map[string]*Session
	agents   map[string]*Agent
	plans    map[string]*Plan
}

// New creates an empty Office.
func New(cfg Config) *Office {
	if cfg.StaleAfter <= 0 {
		cfg.StaleAfter = 10 * time.Minute
	}
	if cfg.PurgeAfter <= 0 {
		cfg.PurgeAfter = time.Hour
	}
	return &Office{
		cfg:      cfg,
		sessions: map[string]*Session{},
		agents:   map[string]*Agent{},
		plans:    map[string]*Plan{},
	}
}

// StaleAfter returns the fade-out threshold.
func (o *Office) StaleAfter() time.Duration { return o.cfg.StaleAfter }

// Apply updates the state from an event and returns what changed.
func (o *Office) Apply(ev event.Event) Change {
	o.mu.Lock()
	defer o.mu.Unlock()

	s := o.touchSession(ev)
	var ch Change
	if lead := o.ensureLead(ev); lead != nil {
		v := o.view(lead, ev.TS)
		ch.Lead = &v
	}
	a := o.agentFor(ev)
	applyAgent(a, ev)
	if o.applyPlans(s, ev) {
		ch.PlansChanged = true
		ch.Plans = o.planList()
	}
	ch.Session = *s
	ch.Agent = o.view(a, ev.TS)
	return ch
}

func (o *Office) touchSession(ev event.Event) *Session {
	s := o.sessions[ev.SessionID]
	if s == nil {
		s = &Session{ID: ev.SessionID, FirstSeen: ev.TS}
		o.sessions[ev.SessionID] = s
	}
	if ev.Project != "" {
		s.Project = ev.Project
	}
	if ev.Cwd != "" {
		s.Cwd = ev.Cwd
	}
	if ev.TS.After(s.LastSeen) {
		s.LastSeen = ev.TS
	}
	switch ev.Hook {
	case "SessionStart":
		s.Ended, s.Error = false, ""
	case "SessionEnd":
		s.Ended = true
	case "UserPromptSubmit":
		s.Error = ""
	case "StopFailure":
		s.Error = ev.Target
		if s.Error == "" {
			s.Error = "error"
		}
	}
	if ev.Command != "" {
		s.LastCommand = ev.Command
	}
	if ev.TicketKey != "" {
		s.TicketKey = ev.TicketKey
	}
	return s
}

func (o *Office) ensureLead(ev event.Event) *Agent {
	key := ev.SessionID + ":main"
	if ev.AgentKey == key {
		return nil
	}
	if _, ok := o.agents[key]; ok {
		return nil
	}
	lead := &Agent{
		Key: key, SessionID: ev.SessionID, Role: event.RoleLead, State: event.StateIdle,
		FirstSeen: ev.TS, StateSince: ev.TS, LastSeen: ev.TS,
	}
	o.agents[key] = lead
	return lead
}

func (o *Office) agentFor(ev event.Event) *Agent {
	a := o.agents[ev.AgentKey]
	if a == nil {
		a = &Agent{
			Key: ev.AgentKey, SessionID: ev.SessionID, AgentID: ev.AgentID, Role: ev.Role,
			State: event.StateIdle, FirstSeen: ev.TS, StateSince: ev.TS,
		}
		o.agents[ev.AgentKey] = a
	}
	return a
}

func applyAgent(a *Agent, ev event.Event) {
	if ev.TS.After(a.LastSeen) {
		a.LastSeen = ev.TS
	}
	// "subagent" is only a fallback for hooks without agent_type: never overwrite a known role with it.
	if ev.Role != "" && (ev.Role != "subagent" || a.Role == "") {
		a.Role = ev.Role
	}
	if ev.State == event.StateNone {
		return
	}
	if ev.State != a.State || ev.Attention != a.Attention {
		a.StateSince = ev.TS
	}
	a.State = ev.State
	a.Attention = ev.Attention
	switch {
	case ev.Tool != "" || ev.Target != "":
		a.Tool, a.Target = ev.Tool, ev.Target
	case ev.State == event.StateArriving || ev.State == event.StateBreak || ev.State == event.StateEnded:
		a.Tool, a.Target = "", ""
	}
}

func (o *Office) applyPlans(s *Session, ev event.Event) bool {
	changed := false
	if ev.TicketKey != "" && (ev.Command == "approve" || ev.Command == "implement") {
		changed = o.setPlan(s, ev.TicketKey, PlanApproved, "inferred", ev.TS) || changed
	}
	if ev.PlanKey != "" {
		status, source := PlanWaiting, "inferred"
		if (s.LastCommand == "approve" || s.LastCommand == "implement") && s.TicketKey == ev.PlanKey {
			status = PlanApproved
		}
		if o.cfg.ReadPlanStatus != nil && s.Cwd != "" {
			if st, ok := o.cfg.ReadPlanStatus(s.Cwd, ev.PlanKey); ok {
				status, source = st, "file"
			}
		}
		changed = o.setPlan(s, ev.PlanKey, status, source, ev.TS) || changed
	}
	return changed
}

func (o *Office) setPlan(s *Session, key, status, source string, ts time.Time) bool {
	scope := s.Cwd
	if scope == "" {
		scope = s.Project
	}
	id := scope + "|" + key
	p := o.plans[id]
	if p != nil && p.Status == status && p.Source == source {
		p.UpdatedAt = ts
		return false
	}
	if p == nil {
		p = &Plan{Cwd: s.Cwd, Project: s.Project, TicketKey: key}
		o.plans[id] = p
	}
	p.Status, p.Source, p.UpdatedAt = status, source, ts
	return true
}

// ProjectForCwd returns the project of a session working in cwd; ok is false for folders no session uses.
func (o *Office) ProjectForCwd(cwd string) (project string, ok bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	for _, s := range o.sessions {
		if cwd != "" && s.Cwd == cwd {
			return s.Project, true
		}
	}
	return "", false
}

// SetPlanStatus records a status read from disk (for example after an approval in the dashboard) and returns
// the plan list.
func (o *Office) SetPlanStatus(cwd, project, ticketKey, status string, ts time.Time) []Plan {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.setPlan(&Session{Cwd: cwd, Project: project}, ticketKey, status, "file", ts)
	return o.planList()
}

func (o *Office) planList() []Plan {
	out := make([]Plan, 0, len(o.plans))
	for _, p := range o.plans {
		out = append(out, *p)
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].UpdatedAt.Equal(out[j].UpdatedAt) {
			return out[i].UpdatedAt.Before(out[j].UpdatedAt)
		}
		return out[i].TicketKey < out[j].TicketKey
	})
	return out
}

func (o *Office) view(a *Agent, now time.Time) Agent {
	v := *a
	v.Stale = now.Sub(a.LastSeen) > o.cfg.StaleAfter
	return v
}

// Snapshot captures the whole state at time now.
func (o *Office) Snapshot(now time.Time, bootID string, seq int64) Snapshot {
	o.mu.Lock()
	defer o.mu.Unlock()

	snap := Snapshot{
		BootID:       bootID,
		Seq:          seq,
		ServerTime:   now.UTC(),
		StaleAfterMs: o.cfg.StaleAfter.Milliseconds(),
		Sessions:     make([]Session, 0, len(o.sessions)),
		Agents:       make([]Agent, 0, len(o.agents)),
		Plans:        o.planList(),
	}
	for _, s := range o.sessions {
		snap.Sessions = append(snap.Sessions, *s)
	}
	for _, a := range o.agents {
		snap.Agents = append(snap.Agents, o.view(a, now))
	}
	sort.Slice(snap.Sessions, func(i, j int) bool {
		if !snap.Sessions[i].FirstSeen.Equal(snap.Sessions[j].FirstSeen) {
			return snap.Sessions[i].FirstSeen.Before(snap.Sessions[j].FirstSeen)
		}
		return snap.Sessions[i].ID < snap.Sessions[j].ID
	})
	sort.Slice(snap.Agents, func(i, j int) bool {
		if !snap.Agents[i].FirstSeen.Equal(snap.Agents[j].FirstSeen) {
			return snap.Agents[i].FirstSeen.Before(snap.Agents[j].FirstSeen)
		}
		return snap.Agents[i].Key < snap.Agents[j].Key
	})
	return snap
}

// Remove drops a session and its agents (the user cleared its barn). With a non-zero notAfter, a session seen
// after that time is kept (it came back to life after the user cleared it).
func (o *Office) Remove(sessionID string, notAfter time.Time) Purged {
	o.mu.Lock()
	defer o.mu.Unlock()
	p := Purged{AgentKeys: []string{}, SessionIDs: []string{}}
	s := o.sessions[sessionID]
	if s == nil || (!notAfter.IsZero() && s.LastSeen.After(notAfter)) {
		return p
	}
	delete(o.sessions, sessionID)
	p.SessionIDs = append(p.SessionIDs, sessionID)
	for key, a := range o.agents {
		if a.SessionID == sessionID {
			delete(o.agents, key)
			p.AgentKeys = append(p.AgentKeys, key)
		}
	}
	sort.Strings(p.AgentKeys)
	return p
}

// Purge removes agents silent for longer than PurgeAfter, sessions left without agents, and old plans.
func (o *Office) Purge(now time.Time) Purged {
	o.mu.Lock()
	defer o.mu.Unlock()

	p := Purged{AgentKeys: []string{}, SessionIDs: []string{}}
	for key, a := range o.agents {
		if now.Sub(a.LastSeen) > o.cfg.PurgeAfter {
			delete(o.agents, key)
			p.AgentKeys = append(p.AgentKeys, key)
		}
	}
	live := map[string]bool{}
	for _, a := range o.agents {
		live[a.SessionID] = true
	}
	for id, s := range o.sessions {
		if !live[id] && now.Sub(s.LastSeen) > o.cfg.PurgeAfter {
			delete(o.sessions, id)
			p.SessionIDs = append(p.SessionIDs, id)
		}
	}
	for id, pl := range o.plans {
		age := now.Sub(pl.UpdatedAt)
		if (pl.Status != PlanWaiting && age > o.cfg.PurgeAfter) || age > planMaxAge {
			delete(o.plans, id)
			p.PlansChanged = true
		}
	}
	if p.PlansChanged {
		p.Plans = o.planList()
	}
	sort.Strings(p.AgentKeys)
	sort.Strings(p.SessionIDs)
	return p
}
