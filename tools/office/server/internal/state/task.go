package state

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// Local tasks: work typed as a description instead of a Jira key (no Jira needed). A task gets the key
// TASK-<YYYYMMDDHHMM>, which looks like a ticket key so the whole flow (/approve, /implement, /ship, /drop, the
// one-ticket lock, the dashboard) treats it like one, and its description is written to documents/<KEY>/task.md,
// where /ticket reads it. Twelve digits never collide with a real Jira project called TASK.

const (
	MaxTaskRunes  = 8000
	maxTitleRunes = 80
	taskPrefix    = "TASK-"
	taskStamp     = "200601021504"
)

var (
	taskKeyRe = regexp.MustCompile(`^TASK-[0-9]{12}$`)

	ErrBadTask = errors.New("describe the task in a few words (8 to 8000 characters)")
)

// IsTaskKey reports whether key is a local task (TASK- and a 12-digit timestamp) rather than a Jira ticket.
func IsTaskKey(key string) bool { return taskKeyRe.MatchString(key) }

// CreateTaskFile picks the key of a new local task (the minute of now, or the next free minute) and writes
// <ws>/documents/<KEY>/task.md with the description verbatim. It returns the key.
func CreateTaskFile(ws, text, by, from string, now time.Time) (string, error) {
	text = strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n"))
	if n := utf8.RuneCountInString(text); n < 8 || n > MaxTaskRunes || !filepath.IsAbs(ws) {
		return "", ErrBadTask
	}
	docs := filepath.Join(ws, "documents")
	if err := os.MkdirAll(docs, 0o755); err != nil {
		return "", err
	}
	t := now.Truncate(time.Minute)
	for i := 0; ; i++ {
		if i == 600 {
			return "", errors.New("no free task key in the next 10 hours")
		}
		key := taskPrefix + t.Format(taskStamp)
		t = t.Add(time.Minute)
		if exists(filepath.Join(ws, ".claude", "work", key)) {
			continue
		}
		dir := filepath.Join(docs, key)
		if err := os.Mkdir(dir, 0o755); err != nil {
			if errors.Is(err, os.ErrExist) {
				continue
			}
			return "", err
		}
		body := fmt.Sprintf("# Task %s\n\n- Created: %s by %s\n- From: %s (no Jira ticket)\n\n## Description\n\n%s\n",
			key, now.Format("2006-01-02 15:04:05 -0700"), oneLineOf(by), oneLineOf(from), text)
		if err := os.WriteFile(filepath.Join(dir, "task.md"), []byte(body), 0o644); err != nil {
			os.RemoveAll(dir)
			return "", err
		}
		return key, nil
	}
}

// RemoveTaskFolder deletes the documents folder CreateTaskFile just made, when the run for it could not start.
func RemoveTaskFolder(ws, key string) error {
	if !IsTaskKey(key) || !filepath.IsAbs(ws) {
		return ErrBadPlanPath
	}
	return os.RemoveAll(filepath.Join(ws, "documents", key))
}

// ReadTaskTitle returns the first line of a local task's description (at most 80 characters), or "".
func ReadTaskTitle(ws, key string) string {
	if !IsTaskKey(key) || !filepath.IsAbs(ws) {
		return ""
	}
	f, err := os.Open(filepath.Join(ws, "documents", key, "task.md"))
	if err != nil {
		return ""
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	inDescription := false
	for n := 0; sc.Scan() && n < 200; n++ {
		line := strings.TrimSpace(sc.Text())
		if !inDescription {
			inDescription = strings.EqualFold(line, "## Description")
			continue
		}
		line = strings.TrimSpace(strings.TrimLeft(line, "#>*-+ \t"))
		if line == "" {
			continue
		}
		if utf8.RuneCountInString(line) > maxTitleRunes {
			line = string([]rune(line)[:maxTitleRunes-1]) + "…"
		}
		return line
	}
	return ""
}

func oneLineOf(s string) string {
	return strings.Join(strings.Fields(s), " ")
}
