package store_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"aioffice/internal/event"
	"aioffice/internal/store"
)

func TestStoreRoundTrip(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "sub", "office.db")
	t0 := time.Date(2026, 10, 31, 12, 0, 0, 0, time.UTC)

	st, err := store.Open(path, nil)
	if err != nil {
		t.Fatal(err)
	}
	evs := []event.Event{
		{Seq: 1, TS: t0, SessionID: "s1", Project: "demo", AgentKey: "s1:main", Role: "lead", Hook: "SessionStart", State: event.StateIdle},
		{Seq: 2, TS: t0.Add(time.Second), SessionID: "s1", Project: "demo", AgentKey: "s1:a1", AgentID: "a1", Role: "db-reader",
			Hook: "PreToolUse", State: event.StateDB, Tool: "mcp__db__find", Target: "SELECT 1"},
		{Seq: 3, TS: t0.Add(2 * time.Second), SessionID: "s1", Project: "demo", AgentKey: "s1:main", Role: "lead",
			Hook: "UserPromptSubmit", State: event.StateThinking, Command: "ticket", TicketKey: "ABC-1"},
		{Seq: 4, TS: t0.Add(3 * time.Second), SessionID: "s2", Project: "demo", AgentKey: "s2:main", Role: "lead",
			Hook: "PermissionRequest", State: event.StateWaiting, Attention: true},
	}
	for _, e := range evs {
		if !st.Enqueue(e) {
			t.Fatalf("enqueue seq %d failed", e.Seq)
		}
	}
	if err := st.Close(); err != nil { // Close flushes the queue
		t.Fatal(err)
	}

	st, err = store.Open(path, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	if n, err := st.MaxSeq(ctx); err != nil || n != 4 {
		t.Fatalf("MaxSeq = %d, %v; want 4", n, err)
	}
	all, err := st.Since(ctx, t0)
	if err != nil || len(all) != 4 || all[0].Seq != 1 {
		t.Fatalf("Since: %d events, err %v", len(all), err)
	}
	if got := all[3]; !got.Attention || got.State != event.StateWaiting || !got.TS.Equal(t0.Add(3*time.Second)) {
		t.Fatalf("wrong round trip: %+v", got)
	}

	hist, err := st.History(ctx, store.HistoryQuery{AgentKey: "s1:a1"})
	if err != nil || len(hist) != 1 || hist[0].Target != "SELECT 1" {
		t.Fatalf("History by agent: %+v, %v", hist, err)
	}
	page, err := st.History(ctx, store.HistoryQuery{SessionID: "s1", Before: 3, Limit: 1})
	if err != nil || len(page) != 1 || page[0].Seq != 2 {
		t.Fatalf("pagination: %+v, %v", page, err)
	}

	sessions, err := st.Sessions(ctx, t0, 10)
	if err != nil || len(sessions) != 2 {
		t.Fatalf("Sessions: %+v, %v", sessions, err)
	}
	if sessions[1].ID != "s1" || sessions[1].TicketKey != "ABC-1" || sessions[1].Events != 3 {
		t.Fatalf("wrong s1 summary: %+v", sessions[1])
	}

	if n, err := st.DeleteBefore(ctx, t0.Add(2*time.Second)); err != nil || n != 2 {
		t.Fatalf("DeleteBefore = %d, %v; want 2", n, err)
	}
}

func TestDismissed(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(filepath.Join(t.TempDir(), "office.db"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	t0 := time.Date(2026, 10, 31, 12, 0, 0, 0, time.UTC)
	if err := st.Dismiss(ctx, []string{"s1", "s2"}, t0); err != nil {
		t.Fatal(err)
	}
	if err := st.Dismiss(ctx, []string{"s2"}, t0.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	got, err := st.Dismissed(ctx, t0.Add(time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || !got["s2"].Equal(t0.Add(time.Hour)) {
		t.Fatalf("Dismissed = %v", got)
	}
}
