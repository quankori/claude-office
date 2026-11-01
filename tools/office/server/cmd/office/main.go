// Command office runs the AI Office backend: it receives Claude Code hook events, keeps state and streams SSE.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"aioffice/internal/api"
	"aioffice/internal/hub"
	"aioffice/internal/runner"
	"aioffice/internal/state"
	"aioffice/internal/store"
	"aioffice/internal/usage"
)

type config struct {
	Host       string
	Port       string
	WebPort    string
	DBPath     string
	StaticDir  string
	StaleAfter time.Duration
	PurgeAfter time.Duration
	Retention  time.Duration
	Origins    []string
	Workspace  string // where the dashboard's runs start and its tickets live
	ClaudeBin  string // explicit Claude Code executable (OFFICE_CLAUDE_BIN)
	NoRuns     bool   // OFFICE_RUNS=0: the dashboard cannot start Claude Code
	RunMode    string // OFFICE_RUN_PERMISSION_MODE: acceptEdits (default) or default
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	if err := run(log); err != nil {
		log.Error("AI Office stopped with an error", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := loadConfig()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	st, err := store.Open(cfg.DBPath, log)
	if err != nil {
		return err
	}
	office := state.New(state.Config{
		StaleAfter:     cfg.StaleAfter,
		PurgeAfter:     cfg.PurgeAfter,
		ReadPlanStatus: state.ReadPlanStatusFile,
	})

	// Rebuild state from recent history so a backend restart does not empty the office.
	recent, err := st.Since(ctx, time.Now().Add(-cfg.PurgeAfter))
	if err != nil {
		_ = st.Close()
		return err
	}
	for _, ev := range recent {
		office.Apply(ev)
	}
	// Barns the user cleared stay cleared, unless their session came back afterwards.
	if dismissed, err := st.Dismissed(ctx, time.Now().Add(-cfg.PurgeAfter)); err != nil {
		log.Warn("cannot read cleared sessions", "err", err)
	} else {
		for id, at := range dismissed {
			office.Remove(id, at)
		}
	}
	maxSeq, err := st.MaxSeq(ctx)
	if err != nil {
		_ = st.Close()
		return err
	}

	rn := newRunner(cfg, log)
	srv := api.New(api.Options{
		Office:         office,
		History:        st,
		Hub:            hub.New(),
		BootID:         newBootID(),
		StartSeq:       maxSeq,
		AllowedOrigins: cfg.Origins,
		StaticDir:      cfg.StaticDir,
		Workspace:      cfg.Workspace,
		Runner:         rn,
		Dismissals:     st,
		Usage:          newUsage(cfg.Workspace),
		Log:            log,
	})

	baseCtx, cancelBase := context.WithCancel(context.Background())
	defer cancelBase()
	httpSrv := &http.Server{
		Addr:              net.JoinHostPort(cfg.Host, cfg.Port),
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		BaseContext:       func(net.Listener) context.Context { return baseCtx },
	}

	go janitor(ctx, srv, st, cfg.Retention, log)

	errCh := make(chan error, 1)
	go func() {
		log.Info("AI Office backend running",
			"url", "http://"+httpSrv.Addr, "db", cfg.DBPath, "rebuilt_events", len(recent), "seq", maxSeq)
		errCh <- httpSrv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			_ = st.Close()
			return fmt.Errorf("listen %s: %w", httpSrv.Addr, err)
		}
	case <-ctx.Done():
		log.Info("shutting down...")
	}

	cancelBase() // close SSE streams so Shutdown does not have to wait for them
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	rn.Shutdown(shutdownCtx) // runs started from the dashboard stop with the backend
	if err := httpSrv.Shutdown(shutdownCtx); err != nil {
		log.Warn("shutdown was not clean", "err", err)
	}
	if n := st.Dropped(); n > 0 {
		log.Warn("some events were not stored because the queue was full", "dropped", n)
	}
	return st.Close()
}

// newRunner sets up starting Claude Code from the dashboard; when the workspace or the executable cannot be
// found, the dashboard says why and the rest of the office works as before.
func newRunner(cfg config, log *slog.Logger) *runner.Runner {
	rc := runner.Config{Workspace: cfg.Workspace, PermissionMode: cfg.RunMode, Log: log}
	var err error
	switch {
	case cfg.NoRuns:
		rc.Problem = "turned off (OFFICE_RUNS=0)"
	case cfg.Workspace == "":
		rc.Problem = "no workspace found; set OFFICE_WORKSPACE"
	default:
		if rc.Bin, err = runner.FindClaude(cfg.ClaudeBin); err != nil {
			rc.Problem = err.Error()
		}
	}
	if rc.Problem != "" {
		log.Warn("the dashboard cannot start Claude Code", "why", rc.Problem)
	} else {
		log.Info("the dashboard can start Claude Code", "claude", rc.Bin, "workspace", rc.Workspace)
	}
	return runner.New(rc)
}

// newUsage counts tokens per ticket from the workspace's Claude Code transcripts.
func newUsage(workspace string) *usage.Counter {
	if workspace == "" {
		return nil
	}
	return usage.New(usage.ProjectDir(usage.ClaudeDir(), workspace))
}

func janitor(ctx context.Context, srv *api.Server, st *store.Store, retention time.Duration, log *slog.Logger) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	var lastCleanup time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			srv.Purge()
			if now.Sub(lastCleanup) >= time.Hour {
				lastCleanup = now
				if n, err := st.DeleteBefore(ctx, now.Add(-retention)); err != nil {
					log.Warn("history cleanup failed", "err", err)
				} else if n > 0 {
					log.Info("old history removed", "events", n)
				}
			}
		}
	}
}

func loadConfig() (config, error) {
	cfg := config{
		Host:      env("OFFICE_HOST", "127.0.0.1"),
		Port:      env("OFFICE_PORT", "4317"),
		WebPort:   env("OFFICE_WEB_PORT", "5173"),
		DBPath:    env("OFFICE_DB", "data/office.db"),
		StaticDir: os.Getenv("OFFICE_STATIC_DIR"),
		ClaudeBin: os.Getenv("OFFICE_CLAUDE_BIN"),
		NoRuns:    os.Getenv("OFFICE_RUNS") == "0",
		RunMode:   env("OFFICE_RUN_PERMISSION_MODE", "acceptEdits"),
	}
	if cfg.RunMode != "acceptEdits" && cfg.RunMode != "default" {
		return cfg, fmt.Errorf("invalid OFFICE_RUN_PERMISSION_MODE: %q (acceptEdits or default)", cfg.RunMode)
	}
	if ws := os.Getenv("OFFICE_WORKSPACE"); ws != "" {
		abs, err := filepath.Abs(ws)
		if err != nil {
			return cfg, fmt.Errorf("invalid OFFICE_WORKSPACE: %w", err)
		}
		cfg.Workspace = abs
	} else if ws, err := runner.FindWorkspace("."); err == nil {
		cfg.Workspace = ws
	}
	var err error
	if cfg.StaleAfter, err = envDuration("OFFICE_STALE_AFTER", 10*time.Minute); err != nil {
		return cfg, err
	}
	if cfg.PurgeAfter, err = envDuration("OFFICE_PURGE_AFTER", time.Hour); err != nil {
		return cfg, err
	}
	days, err := strconv.Atoi(env("OFFICE_RETENTION_DAYS", "7"))
	if err != nil || days < 1 {
		return cfg, fmt.Errorf("invalid OFFICE_RETENTION_DAYS: %q", os.Getenv("OFFICE_RETENTION_DAYS"))
	}
	cfg.Retention = time.Duration(days) * 24 * time.Hour

	for _, h := range []string{"127.0.0.1", "localhost", cfg.Host} {
		for _, p := range []string{cfg.WebPort, cfg.Port} {
			cfg.Origins = append(cfg.Origins, "http://"+net.JoinHostPort(h, p))
		}
	}
	for _, o := range strings.Split(os.Getenv("OFFICE_ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			cfg.Origins = append(cfg.Origins, o)
		}
	}
	return cfg, nil
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func envDuration(key string, def time.Duration) (time.Duration, error) {
	v := os.Getenv(key)
	if v == "" {
		return def, nil
	}
	d, err := time.ParseDuration(v)
	if err != nil || d <= 0 {
		return 0, fmt.Errorf("invalid %s: %q (e.g. 10m, 1h)", key, v)
	}
	return d, nil
}

func newBootID() string {
	b := make([]byte, 6)
	if _, err := rand.Read(b); err != nil {
		return strconv.FormatInt(time.Now().UnixNano(), 36)
	}
	return hex.EncodeToString(b)
}
