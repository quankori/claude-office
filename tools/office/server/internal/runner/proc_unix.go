//go:build unix

package runner

import (
	"os/exec"
	"syscall"
	"time"
)

// setProcessGroup starts Claude Code in its own process group, so stopping it also stops its MCP servers and hooks.
func setProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

// terminate asks the whole group to stop, and kills what is left a few seconds later.
func terminate(cmd *exec.Cmd) error {
	pgid := cmd.Process.Pid
	err := syscall.Kill(-pgid, syscall.SIGTERM)
	time.AfterFunc(4*time.Second, func() { _ = syscall.Kill(-pgid, syscall.SIGKILL) })
	return err
}
