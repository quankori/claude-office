// Package api serves HTTP: it receives hook events, returns state, streams SSE and serves history.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"aioffice/internal/event"
	"aioffice/internal/hub"
	"aioffice/internal/runner"
	"aioffice/internal/state"
	"aioffice/internal/store"
	"aioffice/internal/usage"
)

const maxBody = 64 << 10

// History is the part of the history store the API needs.
type History interface {
	Enqueue(ev event.Event) bool
	History(ctx context.Context, q store.HistoryQuery) ([]event.Event, error)
	Sessions(ctx context.Context, since time.Time, limit int) ([]store.SessionSummary, error)
}

// Options configures a Server.
type Options struct {
	Office         *state.Office
	History        History
	Hub            *hub.Hub
	BootID         string
	StartSeq       int64    // highest stored seq, so seq keeps increasing across restarts
	AllowedOrigins []string // Origins allowed to POST /events (the hook uses curl and sends no Origin)
	StaticDir      string   // web/dist directory; empty = do not serve the UI
	Workspace      string   // the workspace whose tickets (.claude/work/) the dashboard shows and runs start in
	Runner         *runner.Runner
	Dismissals     Dismissals
	Usage          *usage.Counter // tokens per ticket from the transcripts; nil = none
	PingEvery      time.Duration
	Now            func() time.Time
	Log            *slog.Logger
}

// Server is the AI Office HTTP API.
type Server struct {
	opt     Options
	origins map[string]bool

	mu  sync.Mutex // keeps the order: assign seq → update state → publish SSE
	seq int64

	permMu sync.Mutex
	perms  map[string]*pendingPermission
}

// New creates a Server.
func New(opt Options) *Server {
	if opt.Now == nil {
		opt.Now = time.Now
	}
	if opt.Log == nil {
		opt.Log = slog.Default()
	}
	if opt.PingEvery <= 0 {
		opt.PingEvery = 15 * time.Second
	}
	origins := map[string]bool{}
	for _, o := range opt.AllowedOrigins {
		origins[o] = true
	}
	s := &Server{opt: opt, origins: origins, seq: opt.StartSeq, perms: map[string]*pendingPermission{}}
	if opt.Runner != nil {
		opt.Runner.Attach(s)
	}
	return s
}

// Handler returns the http.Handler with every route.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /events", s.postEvent)
	mux.HandleFunc("GET /state", s.getState)
	mux.HandleFunc("GET /stream", s.stream)
	mux.HandleFunc("GET /history", s.getHistory)
	mux.HandleFunc("GET /sessions", s.getSessions)
	mux.HandleFunc("POST /permissions", s.postPermission)
	mux.HandleFunc("GET /permissions/{id}/wait", s.waitPermission)
	mux.HandleFunc("POST /permissions/{id}/decide", s.decidePermission)
	mux.HandleFunc("GET /plan", s.getPlan)
	mux.HandleFunc("POST /plan/approve", s.approvePlan)
	mux.HandleFunc("GET /tickets", s.getTickets)
	mux.HandleFunc("GET /tickets/{key}/docs/{name}", s.getTicketDoc)
	mux.HandleFunc("GET /tickets/{key}/diff", s.getTicketDiff)
	mux.HandleFunc("GET /tickets/{key}/usage", s.getTicketUsage)
	mux.HandleFunc("GET /runs/{id}/log", s.getRunLog)
	mux.HandleFunc("POST /actions/runs", s.startRun)
	mux.HandleFunc("POST /actions/runs/{id}/reply", s.replyRun)
	mux.HandleFunc("POST /actions/runs/{id}/stop", s.stopRun)
	mux.HandleFunc("POST /actions/dismiss", s.dismissSessions)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok": true, "bootId": s.opt.BootID, "clients": s.opt.Hub.Count(), "runner": s.opt.Runner.Info(),
		})
	})
	if s.opt.StaticDir != "" {
		mux.Handle("GET /", spa(s.opt.StaticDir))
	}
	return mux
}

type streamEvent struct {
	BootID string      `json:"bootId"`
	Seq    int64       `json:"seq"`
	Event  event.Event `json:"event"`
	state.Change
}

func (s *Server) postEvent(w http.ResponseWriter, r *http.Request) {
	if o := r.Header.Get("Origin"); o != "" && !s.origins[o] {
		http.Error(w, "origin not allowed", http.StatusForbidden)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			http.Error(w, "body too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "cannot read body", http.StatusBadRequest)
		return
	}
	ev, err := event.Normalize(body, s.opt.Now())
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	s.mu.Lock()
	s.seq++
	ev.Seq = s.seq
	change := s.opt.Office.Apply(ev)
	s.opt.History.Enqueue(ev)
	frame, err := hub.Frame("event", streamEvent{BootID: s.opt.BootID, Seq: ev.Seq, Event: ev, Change: change})
	if err == nil {
		s.opt.Hub.Publish(frame)
	}
	s.mu.Unlock()

	if err != nil {
		s.opt.Log.Error("cannot publish event", "seq", ev.Seq, "err", err)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) getState(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	snap := s.opt.Office.Snapshot(s.opt.Now(), s.opt.BootID, s.seq)
	s.mu.Unlock()
	s.permMu.Lock()
	perms := s.permissionList()
	s.permMu.Unlock()
	writeJSON(w, http.StatusOK, stateWithPermissions{
		Snapshot: snap, Permissions: perms, Runs: s.runs(), Runner: s.opt.Runner.Info(),
	})
}

// Purge removes stale agents/sessions and tells the clients.
func (s *Server) Purge() {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.opt.Office.Purge(s.opt.Now())
	if p.Empty() {
		return
	}
	frame, err := hub.Frame("purge", p)
	if err != nil {
		s.opt.Log.Error("cannot publish purge", "err", err)
		return
	}
	s.opt.Hub.Publish(frame)
}

func (s *Server) stream(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Accel-Buffering", "no")

	msgs, cancel := s.opt.Hub.Subscribe(256)
	defer cancel()

	s.mu.Lock()
	seq := s.seq
	s.mu.Unlock()
	hello, err := hub.Frame("hello", map[string]any{"bootId": s.opt.BootID, "seq": seq})
	if err != nil {
		return
	}
	if _, err := io.WriteString(w, "retry: 2000\n\n"); err != nil {
		return
	}
	if _, err := w.Write(hello); err != nil {
		return
	}
	if err := rc.Flush(); err != nil {
		return
	}

	ticker := time.NewTicker(s.opt.PingEvery)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case msg, ok := <-msgs:
			if !ok {
				return // dropped for reading too slowly; the client reconnects and refetches /state
			}
			if _, err := w.Write(msg); err != nil {
				return
			}
		case now := <-ticker.C:
			ping, _ := hub.Frame("ping", map[string]any{"t": now.UTC()})
			if _, err := w.Write(ping); err != nil {
				return
			}
		}
		if err := rc.Flush(); err != nil {
			return
		}
	}
}

func (s *Server) getHistory(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	hq := store.HistoryQuery{
		SessionID: q.Get("session"),
		AgentKey:  q.Get("agent"),
		Before:    parseInt(q.Get("before"), 0),
		Limit:     int(parseInt(q.Get("limit"), 100)),
	}
	if hq.Limit < 1 || hq.Limit > 500 {
		hq.Limit = 100
	}
	items, err := s.opt.History.History(r.Context(), hq)
	if err != nil {
		s.opt.Log.Error("read history", "err", err)
		http.Error(w, "cannot read history", http.StatusInternalServerError)
		return
	}
	var next int64
	if len(items) == hq.Limit {
		next = items[len(items)-1].Seq
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextBefore": next})
}

func (s *Server) getSessions(w http.ResponseWriter, r *http.Request) {
	items, err := s.opt.History.Sessions(r.Context(), s.opt.Now().Add(-24*time.Hour), 50)
	if err != nil {
		s.opt.Log.Error("read sessions", "err", err)
		http.Error(w, "cannot read sessions", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func parseInt(v string, def int64) int64 {
	if v == "" {
		return def
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil || n < 0 {
		return def
	}
	return n
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// spa serves web/dist; paths without a file fall back to index.html.
func spa(dir string) http.Handler {
	files := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := filepath.Join(dir, filepath.FromSlash(filepath.Clean("/"+r.URL.Path)))
		if info, err := os.Stat(p); err != nil || info.IsDir() && !strings.HasSuffix(r.URL.Path, "/") {
			http.ServeFile(w, r, filepath.Join(dir, "index.html"))
			return
		}
		files.ServeHTTP(w, r)
	})
}
