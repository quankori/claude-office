package state_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"aioffice/internal/state"
)

func TestCreateTaskFile(t *testing.T) {
	ws := t.TempDir()
	now := time.Date(2026, 11, 2, 14, 37, 21, 0, time.UTC)
	text := "Add a dark mode switch to the settings page\r\n\r\n- remember the choice\n"

	key, err := state.CreateTaskFile(ws, text, "Cory", "AI Office dashboard", now)
	if err != nil {
		t.Fatal(err)
	}
	if key != "TASK-202611021437" || !state.IsTaskKey(key) {
		t.Fatalf("key = %q", key)
	}
	b, err := os.ReadFile(filepath.Join(ws, "documents", key, "task.md"))
	if err != nil {
		t.Fatal(err)
	}
	body := string(b)
	for _, want := range []string{"# Task TASK-202611021437\n", "- Created: 2026-11-02 14:37:21 +0000 by Cory\n",
		"- From: AI Office dashboard (no Jira ticket)\n", "## Description\n\nAdd a dark mode switch to the settings page\n\n- remember the choice\n"} {
		if !strings.Contains(body, want) {
			t.Fatalf("task.md misses %q:\n%s", want, body)
		}
	}
	if got := state.ReadTaskTitle(ws, key); got != "Add a dark mode switch to the settings page" {
		t.Fatalf("title = %q", got)
	}

	// The same minute again, and a minute whose ticket folder already exists: the next free minute is used.
	if err := os.MkdirAll(filepath.Join(ws, ".claude", "work", "TASK-202611021438"), 0o755); err != nil {
		t.Fatal(err)
	}
	key2, err := state.CreateTaskFile(ws, "Second task, same minute", "Cory", "test", now)
	if err != nil || key2 != "TASK-202611021439" {
		t.Fatalf("second key = %q, %v", key2, err)
	}

	if err := state.RemoveTaskFolder(ws, key2); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(ws, "documents", key2)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("RemoveTaskFolder left the folder")
	}
	if err := state.RemoveTaskFolder(ws, "ABC-1"); err == nil {
		t.Fatal("RemoveTaskFolder must refuse a Jira key")
	}
}

func TestCreateTaskFileRejects(t *testing.T) {
	ws := t.TempDir()
	for _, text := range []string{"", "   ", "short", strings.Repeat("x", state.MaxTaskRunes+1)} {
		if _, err := state.CreateTaskFile(ws, text, "a", "b", time.Now()); !errors.Is(err, state.ErrBadTask) {
			t.Fatalf("text of %d characters: err = %v", len(text), err)
		}
	}
	if _, err := state.CreateTaskFile("relative", "a long enough task", "a", "b", time.Now()); !errors.Is(err, state.ErrBadTask) {
		t.Fatalf("relative workspace: err = %v", err)
	}
}

func TestIsTaskKeyAndTitle(t *testing.T) {
	for key, want := range map[string]bool{
		"TASK-202611021437": true, "TASK-123": false, "ABC-202611021437": false, "TASK-2026110214370": false,
	} {
		if state.IsTaskKey(key) != want {
			t.Fatalf("IsTaskKey(%q) != %v", key, want)
		}
	}
	ws := t.TempDir()
	long := strings.Repeat("é", 100)
	if err := os.MkdirAll(filepath.Join(ws, "documents", "TASK-202611021437"), 0o755); err != nil {
		t.Fatal(err)
	}
	md := "# Task TASK-202611021437\n\n- Created: x\n\n## Description\n\n## " + long + "\n"
	if err := os.WriteFile(filepath.Join(ws, "documents", "TASK-202611021437", "task.md"), []byte(md), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := state.ReadTaskTitle(ws, "TASK-202611021437"); got != strings.Repeat("é", 79)+"…" {
		t.Fatalf("long title = %q", got)
	}
	if got := state.ReadTaskTitle(ws, "TASK-202611021438"); got != "" {
		t.Fatalf("missing task.md: title = %q", got)
	}
}
