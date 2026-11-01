package state

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const (
	PlanDone    = "DONE"    // /ship opened the merge requests (.claude/work/<KEY>/done.md)
	PlanDropped = "DROPPED" // abandoned with /drop (.claude/work/<KEY>/dropped.md)

	maxPlanBytes = 1 << 20
)

var (
	planStatusRe = regexp.MustCompile(`(?m)^Status:\s*([A-Z_]+)`)
	planFinalRe  = regexp.MustCompile(`(?m)^STATUS:\s*WAITING_APPROVAL[ \t]*$`)
	ticketKeyRe  = regexp.MustCompile(`^[A-Z][A-Z0-9]+-[0-9]+$`)

	ErrBadPlanPath    = errors.New("invalid project folder or ticket key")
	ErrPlanNotWaiting = errors.New("the plan is not waiting for approval")
)

func ticketDir(cwd, ticketKey string) (string, bool) {
	if !filepath.IsAbs(cwd) || !ticketKeyRe.MatchString(ticketKey) {
		return "", false
	}
	return filepath.Join(cwd, ".claude", "work", ticketKey), true
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// ReadPlanStatusFile returns the ticket's status: DONE or DROPPED when /ship or /drop closed it, otherwise the
// "Status: X" line in the first 4KB of <cwd>/.claude/work/<KEY>/plan.md. It reads only that folder; cwd must be
// absolute and key must look like a ticket key.
func ReadPlanStatusFile(cwd, ticketKey string) (string, bool) {
	dir, ok := ticketDir(cwd, ticketKey)
	if !ok {
		return "", false
	}
	if exists(filepath.Join(dir, "done.md")) {
		return PlanDone, true
	}
	if exists(filepath.Join(dir, "dropped.md")) {
		return PlanDropped, true
	}
	f, err := os.Open(filepath.Join(dir, "plan.md"))
	if err != nil {
		return "", false
	}
	defer f.Close()

	buf := make([]byte, 4096)
	n, err := io.ReadFull(f, buf)
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		return "", false
	}
	m := planStatusRe.FindSubmatch(buf[:n])
	if m == nil {
		return "", false
	}
	return string(m[1]), true
}

// ReadPlanFile returns the text of <cwd>/.claude/work/<KEY>/plan.md (at most 1 MB).
func ReadPlanFile(cwd, ticketKey string) (string, error) {
	dir, ok := ticketDir(cwd, ticketKey)
	if !ok {
		return "", ErrBadPlanPath
	}
	f, err := os.Open(filepath.Join(dir, "plan.md"))
	if err != nil {
		return "", err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxPlanBytes))
	return string(b), err
}

// ApprovePlanFile approves a plan the way /approve does when there are no notes: the first "Status:" line and
// the final "STATUS:" line become APPROVED, and an entry is appended to approval.md next to it.
func ApprovePlanFile(cwd, ticketKey, approver string, now time.Time) error {
	dir, ok := ticketDir(cwd, ticketKey)
	if !ok {
		return ErrBadPlanPath
	}
	planPath := filepath.Join(dir, "plan.md")
	text, err := ReadPlanFile(cwd, ticketKey)
	if err != nil {
		return err
	}
	loc := planStatusRe.FindStringSubmatchIndex(text)
	if loc == nil || text[loc[2]:loc[3]] != PlanWaiting {
		return ErrPlanNotWaiting
	}
	text = text[:loc[2]] + PlanApproved + text[loc[3]:]
	if all := planFinalRe.FindAllStringIndex(text, -1); len(all) > 0 {
		last := all[len(all)-1]
		text = text[:last[0]] + "STATUS: " + PlanApproved + text[last[1]:]
	}
	if err := writeFileAtomic(planPath, []byte(text)); err != nil {
		return err
	}

	stamp := now.Format("2006-01-02 15:04:05 -0700")
	var b strings.Builder
	approvalPath := filepath.Join(dir, "approval.md")
	if !exists(approvalPath) {
		fmt.Fprintf(&b, "# Approval %s\n", ticketKey)
	}
	fmt.Fprintf(&b, "\n## %s\n- Approver: %s (AI Office dashboard)\n- Time: %s\n- Plan: .claude/work/%s/plan.md\n- Notes: none\n- Changes applied to the plan: none\n",
		stamp, approver, stamp, ticketKey)
	f, err := os.OpenFile(approvalPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := f.WriteString(b.String()); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

func writeFileAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".plan-*.tmp")
	if err != nil {
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Chmod(0o644); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return os.Rename(tmp.Name(), path)
}
