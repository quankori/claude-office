// Package store keeps the event history in SQLite (modernc.org/sqlite, no CGO).
// Writes go through a single goroutine so POST /events never waits for the disk.
package store

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "modernc.org/sqlite"

	"aioffice/internal/event"
)

const (
	queueSize = 1024
	maxBatch  = 256
	columns   = "seq, ts, session_id, project, cwd, agent_key, agent_id, role, hook, state, tool, target, ticket_key, command, plan_key, attention"
)

var schema = []string{
	`CREATE TABLE IF NOT EXISTS events (
		seq        INTEGER PRIMARY KEY,
		ts         INTEGER NOT NULL,
		session_id TEXT NOT NULL,
		project    TEXT NOT NULL,
		cwd        TEXT NOT NULL,
		agent_key  TEXT NOT NULL,
		agent_id   TEXT NOT NULL,
		role       TEXT NOT NULL,
		hook       TEXT NOT NULL,
		state      TEXT NOT NULL,
		tool       TEXT NOT NULL,
		target     TEXT NOT NULL,
		ticket_key TEXT NOT NULL,
		command    TEXT NOT NULL,
		plan_key   TEXT NOT NULL,
		attention  INTEGER NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id, seq)`,
	`CREATE INDEX IF NOT EXISTS idx_events_agent ON events(agent_key, seq)`,
	`CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts)`,
	// Sessions the user cleared from the farm; ts in Unix milliseconds.
	`CREATE TABLE IF NOT EXISTS dismissed (
		session_id TEXT PRIMARY KEY,
		ts         INTEGER NOT NULL
	)`,
}

// Store is the event history store.
type Store struct {
	db        *sql.DB
	queue     chan event.Event
	wg        sync.WaitGroup
	closeOnce sync.Once
	dropped   atomic.Int64
	log       *slog.Logger
}

// HistoryQuery filters history; Before = 0 means newest.
type HistoryQuery struct {
	SessionID string
	AgentKey  string
	Before    int64
	Limit     int
}

// SessionSummary summarizes one session in the history.
type SessionSummary struct {
	ID        string    `json:"id"`
	Project   string    `json:"project"`
	TicketKey string    `json:"ticketKey,omitempty"`
	FirstSeen time.Time `json:"firstSeen"`
	LastSeen  time.Time `json:"lastSeen"`
	Events    int       `json:"events"`
	Ended     bool      `json:"ended"`
}

// Open opens (or creates) the DB at path and starts the writer goroutine.
func Open(path string, log *slog.Logger) (*Store, error) {
	if dir := filepath.Dir(path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("create DB directory: %w", err)
		}
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, fmt.Errorf("open SQLite: %w", err)
	}
	db.SetMaxOpenConns(1)
	stmts := append([]string{
		"PRAGMA journal_mode=WAL",
		"PRAGMA busy_timeout=5000",
		"PRAGMA synchronous=NORMAL",
	}, schema...)
	for _, q := range stmts {
		if _, err := db.Exec(q); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("init DB (%s): %w", strings.Fields(q)[0], err)
		}
	}
	if log == nil {
		log = slog.Default()
	}
	s := &Store{db: db, queue: make(chan event.Event, queueSize), log: log}
	s.wg.Add(1)
	go s.writer()
	return s, nil
}

// Enqueue queues an event for writing; when the queue is full the event is dropped (the hook is never blocked).
func (s *Store) Enqueue(ev event.Event) bool {
	select {
	case s.queue <- ev:
		return true
	default:
		s.dropped.Add(1)
		return false
	}
}

// Dropped is the number of events dropped because the queue was full.
func (s *Store) Dropped() int64 { return s.dropped.Load() }

// Close flushes the queue and closes the DB. Do not call Enqueue after Close.
func (s *Store) Close() error {
	s.closeOnce.Do(func() { close(s.queue) })
	s.wg.Wait()
	return s.db.Close()
}

func (s *Store) writer() {
	defer s.wg.Done()
	batch := make([]event.Event, 0, maxBatch)
	for ev := range s.queue {
		batch = append(batch[:0], ev)
	drain:
		for len(batch) < maxBatch {
			select {
			case next, ok := <-s.queue:
				if !ok {
					break drain
				}
				batch = append(batch, next)
			default:
				break drain
			}
		}
		if err := s.insert(batch); err != nil {
			s.log.Error("writing history failed", "events", len(batch), "err", err)
		}
	}
}

func (s *Store) insert(evs []event.Event) error {
	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	stmt, err := tx.Prepare("INSERT OR REPLACE INTO events (" + columns + ") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
	if err != nil {
		return fmt.Errorf("prepare: %w", err)
	}
	defer stmt.Close()
	for _, e := range evs {
		attention := 0
		if e.Attention {
			attention = 1
		}
		if _, err := stmt.Exec(e.Seq, e.TS.UnixMilli(), e.SessionID, e.Project, e.Cwd, e.AgentKey, e.AgentID,
			e.Role, e.Hook, string(e.State), e.Tool, e.Target, e.TicketKey, e.Command, e.PlanKey, attention); err != nil {
			return fmt.Errorf("insert seq %d: %w", e.Seq, err)
		}
	}
	return tx.Commit()
}

type scanner interface{ Scan(dest ...any) error }

func scanEvent(sc scanner) (event.Event, error) {
	var (
		e         event.Event
		ts        int64
		st        string
		attention int
	)
	if err := sc.Scan(&e.Seq, &ts, &e.SessionID, &e.Project, &e.Cwd, &e.AgentKey, &e.AgentID, &e.Role, &e.Hook,
		&st, &e.Tool, &e.Target, &e.TicketKey, &e.Command, &e.PlanKey, &attention); err != nil {
		return event.Event{}, err
	}
	e.TS = time.UnixMilli(ts).UTC()
	e.State = event.State(st)
	e.Attention = attention != 0
	return e, nil
}

func (s *Store) queryEvents(ctx context.Context, q string, args ...any) ([]event.Event, error) {
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []event.Event{}
	for rows.Next() {
		e, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// MaxSeq returns the highest stored seq (0 when the DB is empty).
func (s *Store) MaxSeq(ctx context.Context) (int64, error) {
	var n sql.NullInt64
	if err := s.db.QueryRowContext(ctx, "SELECT MAX(seq) FROM events").Scan(&n); err != nil {
		return 0, fmt.Errorf("max seq: %w", err)
	}
	return n.Int64, nil
}

// Since returns events from time t on, in increasing seq order (used to rebuild state at startup).
func (s *Store) Since(ctx context.Context, t time.Time) ([]event.Event, error) {
	evs, err := s.queryEvents(ctx, "SELECT "+columns+" FROM events WHERE ts >= ? ORDER BY seq", t.UnixMilli())
	if err != nil {
		return nil, fmt.Errorf("read recent events: %w", err)
	}
	return evs, nil
}

// History returns events newest first, filtered by session/agent, paginated by seq.
func (s *Store) History(ctx context.Context, q HistoryQuery) ([]event.Event, error) {
	where := []string{"1=1"}
	var args []any
	if q.SessionID != "" {
		where = append(where, "session_id = ?")
		args = append(args, q.SessionID)
	}
	if q.AgentKey != "" {
		where = append(where, "agent_key = ?")
		args = append(args, q.AgentKey)
	}
	if q.Before > 0 {
		where = append(where, "seq < ?")
		args = append(args, q.Before)
	}
	limit := q.Limit
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	args = append(args, limit)
	evs, err := s.queryEvents(ctx,
		"SELECT "+columns+" FROM events WHERE "+strings.Join(where, " AND ")+" ORDER BY seq DESC LIMIT ?", args...)
	if err != nil {
		return nil, fmt.Errorf("read history: %w", err)
	}
	return evs, nil
}

// Sessions summarizes the sessions with events since since, newest first.
func (s *Store) Sessions(ctx context.Context, since time.Time, limit int) ([]SessionSummary, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT e.session_id, MAX(e.project), MIN(e.ts), MAX(e.ts), COUNT(*),
		       MAX(CASE WHEN e.hook = 'SessionEnd' THEN 1 ELSE 0 END),
		       COALESCE((SELECT t.ticket_key FROM events t
		                 WHERE t.session_id = e.session_id AND t.ticket_key <> ''
		                 ORDER BY t.seq DESC LIMIT 1), '')
		FROM events e
		WHERE e.ts >= ?
		GROUP BY e.session_id
		ORDER BY MAX(e.ts) DESC
		LIMIT ?`, since.UnixMilli(), limit)
	if err != nil {
		return nil, fmt.Errorf("read sessions: %w", err)
	}
	defer rows.Close()
	out := []SessionSummary{}
	for rows.Next() {
		var (
			ss          SessionSummary
			first, last int64
			ended       int
		)
		if err := rows.Scan(&ss.ID, &ss.Project, &first, &last, &ss.Events, &ended, &ss.TicketKey); err != nil {
			return nil, fmt.Errorf("read sessions: %w", err)
		}
		ss.FirstSeen, ss.LastSeen, ss.Ended = time.UnixMilli(first).UTC(), time.UnixMilli(last).UTC(), ended != 0
		out = append(out, ss)
	}
	return out, rows.Err()
}

// DeleteBefore removes events (and records of cleared sessions) older than t (history retention).
func (s *Store) DeleteBefore(ctx context.Context, t time.Time) (int64, error) {
	res, err := s.db.ExecContext(ctx, "DELETE FROM events WHERE ts < ?", t.UnixMilli())
	if err != nil {
		return 0, fmt.Errorf("delete old history: %w", err)
	}
	if _, err := s.db.ExecContext(ctx, "DELETE FROM dismissed WHERE ts < ?", t.UnixMilli()); err != nil {
		return 0, fmt.Errorf("delete old dismissals: %w", err)
	}
	return res.RowsAffected()
}

// Dismiss records that the user cleared these sessions from the farm at time t.
func (s *Store) Dismiss(ctx context.Context, ids []string, t time.Time) error {
	for _, id := range ids {
		if _, err := s.db.ExecContext(ctx,
			"INSERT INTO dismissed (session_id, ts) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET ts = excluded.ts",
			id, t.UnixMilli()); err != nil {
			return fmt.Errorf("record dismissal: %w", err)
		}
	}
	return nil
}

// Dismissed returns the sessions cleared since t and when.
func (s *Store) Dismissed(ctx context.Context, since time.Time) (map[string]time.Time, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT session_id, ts FROM dismissed WHERE ts >= ?", since.UnixMilli())
	if err != nil {
		return nil, fmt.Errorf("read dismissals: %w", err)
	}
	defer rows.Close()
	out := map[string]time.Time{}
	for rows.Next() {
		var id string
		var ts int64
		if err := rows.Scan(&id, &ts); err != nil {
			return nil, fmt.Errorf("read dismissals: %w", err)
		}
		out[id] = time.UnixMilli(ts).UTC()
	}
	return out, rows.Err()
}
