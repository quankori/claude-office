#!/usr/bin/env bash
# UserPromptSubmit: one ticket at a time. A ticket is open while .claude/work/<KEY>/ has ticket.md or plan.md and
# neither done.md (written by /ship once the merge requests exist) nor dropped.md (written by /drop).
# While one is open, /ticket, /approve, /implement and /ship for any other ticket are blocked; /drop always works.
# "/ticket <description>" (no key: a new local task, TASK-<time>) is blocked while any ticket is open.
# Exit 2 blocks the prompt and shows the message to the user. Written for bash 3.2+ (macOS) and Linux.

command -v jq >/dev/null 2>&1 || exit 0
INPUT=$(cat)
PROMPT=$(printf '%s' "$INPUT" | jq -r '.prompt // empty' 2>/dev/null)
ROOT=${CLAUDE_PROJECT_DIR:-$PWD}

CMD_RE='^[[:space:]]*/(ticket|approve|implement|ship)[[:space:]]+([A-Za-z][A-Za-z0-9]*-[0-9]+)([[:space:]]|$)'
TASK_RE='^[[:space:]]*/ticket[[:space:]]+[^[:space:]]'
KEY_RE='^[A-Z][A-Z0-9]*-[0-9]+$'
if [[ $PROMPT =~ $CMD_RE ]]; then
  command=${BASH_REMATCH[1]}
  key=$(printf '%s' "${BASH_REMATCH[2]}" | tr '[:lower:]' '[:upper:]')
  what="/$command $key"
elif [[ $PROMPT =~ $TASK_RE ]]; then
  command=ticket key="" what="a new task (/ticket <description>)"
else
  exit 0
fi

open=""
for dir in "$ROOT"/.claude/work/*/; do
  [ -d "$dir" ] || continue
  k=$(basename "$dir")
  [[ $k =~ $KEY_RE ]] || continue
  [ "$k" != "$key" ] || continue
  if [ -f "$dir/done.md" ] || [ -f "$dir/dropped.md" ]; then
    continue
  fi
  if [ -f "$dir/ticket.md" ] || [ -f "$dir/plan.md" ]; then
    open="$open $k"
  fi
done
[ -n "$open" ] || exit 0

first=${open# }
first=${first%% *}
{
  echo "One ticket at a time: $first is still open, so $what is blocked."
  echo "Finish $first first (/implement $first ends with /ship, which closes it), or drop it with /drop $first."
} >&2
exit 2
