#!/usr/bin/env bash
# PreToolUse(Edit|Write|MultiEdit|NotebookEdit): edits to the guard rails always ask the user, even in a mode that
# accepts edits on its own (runs started from the AI Office dashboard use acceptEdits): CLAUDE.md,
# .claude/settings*.json, .claude/hooks/, .claude/agents/, .claude/commands/, .mcp.json.
# Prints permissionDecision "ask" for those files; exit 0 without output for everything else. Never blocks.

command -v jq >/dev/null 2>&1 || exit 0
FILE=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' 2>/dev/null)
[ -n "$FILE" ] || exit 0

case "$FILE" in
  CLAUDE.md | */CLAUDE.md | .claude/settings*.json | */.claude/settings*.json | .claude/hooks/* | */.claude/hooks/* | \
    .claude/agents/* | */.claude/agents/* | .claude/commands/* | */.claude/commands/* | .mcp.json | */.mcp.json)
    printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"guard-edit: changes to the guard rails always need the user'"'"'s approval"}}'
    ;;
esac
exit 0
