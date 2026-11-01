#!/usr/bin/env bash
# PostToolUse(Edit|Write): format the edited file with the formatter of the repo that contains it.
# - .go: goimports, falling back to gofmt.
# - Frontend files: the nearest node_modules/.bin/prettier (run from that repo's root so it picks up .prettierrc/.prettierignore).
# Never blocks: always exits 0.

command -v jq >/dev/null 2>&1 || exit 0
f=$(jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0
[ -n "$f" ] && [ -f "$f" ] || exit 0

case "$f" in
  *.go)
    if command -v goimports >/dev/null 2>&1; then
      goimports -w "$f" >/dev/null 2>&1
    elif command -v gofmt >/dev/null 2>&1; then
      gofmt -w "$f" >/dev/null 2>&1
    fi
    ;;
  *.ts | *.tsx | *.js | *.jsx | *.mjs | *.cjs | *.mts | *.cts | *.css | *.scss | *.less | *.json)
    d=$(dirname "$f")
    while :; do
      if [ -x "$d/node_modules/.bin/prettier" ]; then
        (cd "$d" && ./node_modules/.bin/prettier --write --ignore-unknown "$f" >/dev/null 2>&1)
        break
      fi
      if [ "$d" = "/" ] || [ "$d" = "." ] || [ "$d" = "${CLAUDE_PROJECT_DIR:-/}" ]; then break; fi
      d=$(dirname "$d")
    done
    ;;
esac
exit 0
