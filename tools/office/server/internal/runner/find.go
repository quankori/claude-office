package runner

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// FindWorkspace walks up from start to the folder that holds .claude/commands/ticket.md (the workspace root).
func FindWorkspace(start string) (string, error) {
	dir, err := filepath.Abs(start)
	if err != nil {
		return "", err
	}
	for {
		if info, err := os.Stat(filepath.Join(dir, ".claude", "commands", "ticket.md")); err == nil && !info.IsDir() {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("no workspace (.claude/commands/ticket.md) above " + start + "; set OFFICE_WORKSPACE")
		}
		dir = parent
	}
}

// FindClaude returns the Claude Code executable: explicit when set, otherwise the first that exists of
// ~/.local/bin/claude, ~/.claude/local/claude, claude on PATH (not a Windows one seen from WSL under /mnt/), and
// the newest native binary bundled with the VS Code / Cursor extension.
func FindClaude(explicit string) (string, error) {
	if explicit != "" {
		if p, err := exec.LookPath(explicit); err == nil {
			return p, nil
		}
		return "", errors.New("OFFICE_CLAUDE_BIN is not an executable: " + explicit)
	}
	home, _ := os.UserHomeDir()
	var candidates []string
	if home != "" {
		candidates = append(candidates, filepath.Join(home, ".local", "bin", "claude"), filepath.Join(home, ".claude", "local", "claude"))
	}
	if p, err := exec.LookPath("claude"); err == nil && !strings.HasPrefix(p, "/mnt/") {
		candidates = append(candidates, p)
	}
	if home != "" {
		var bundled []string
		for _, dir := range []string{".vscode-server", ".vscode", ".cursor-server", ".cursor"} {
			m, _ := filepath.Glob(filepath.Join(home, dir, "extensions", "anthropic.claude-code-*", "resources", "native-binary", "claude"))
			bundled = append(bundled, m...)
		}
		sort.SliceStable(bundled, func(i, j int) bool { return newerVersion(extVersion(bundled[i]), extVersion(bundled[j])) })
		candidates = append(candidates, bundled...)
	}
	for _, c := range candidates {
		if info, err := os.Stat(c); err == nil && !info.IsDir() && info.Mode()&0o111 != 0 {
			return c, nil
		}
	}
	return "", errors.New("Claude Code not found; install it (https://code.claude.com) or set OFFICE_CLAUDE_BIN")
}

// extVersion reads "2.1.314" out of .../anthropic.claude-code-2.1.314-linux-x64/resources/native-binary/claude.
func extVersion(p string) []int {
	name := filepath.Base(filepath.Dir(filepath.Dir(filepath.Dir(p))))
	name = strings.TrimPrefix(name, "anthropic.claude-code-")
	var out []int
	for _, part := range strings.Split(name, ".") {
		digits := part
		if i := strings.IndexFunc(part, func(r rune) bool { return r < '0' || r > '9' }); i >= 0 {
			digits = part[:i]
		}
		n, err := strconv.Atoi(digits)
		if err != nil {
			break
		}
		out = append(out, n)
	}
	return out
}

func newerVersion(a, b []int) bool {
	for i := 0; i < len(a) && i < len(b); i++ {
		if a[i] != b[i] {
			return a[i] > b[i]
		}
	}
	return len(a) > len(b)
}
