package state

import (
	"io"
	"os"
	"path/filepath"
	"regexp"
)

var (
	planStatusRe = regexp.MustCompile(`(?m)^Status:\s*([A-Z_]+)`)
	ticketKeyRe  = regexp.MustCompile(`^[A-Z][A-Z0-9]+-[0-9]+$`)
)

// ReadPlanStatusFile reads the "Status: X" line in the first 4KB of <cwd>/.claude/work/<KEY>/plan.md.
// It reads exactly that path only; cwd must be absolute and key must look like a ticket key.
func ReadPlanStatusFile(cwd, ticketKey string) (string, bool) {
	if !filepath.IsAbs(cwd) || !ticketKeyRe.MatchString(ticketKey) {
		return "", false
	}
	f, err := os.Open(filepath.Join(cwd, ".claude", "work", ticketKey, "plan.md"))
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
