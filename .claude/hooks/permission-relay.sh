#!/usr/bin/env bash
# PermissionRequest: answer Claude Code's permission prompts in the AI Office dashboard.
# When a dashboard tab is open, the request appears there with Allow / Deny and this hook waits up to
# CLAUDE_OFFICE_APPROVE_WAIT seconds (default 60, at most 65) for the answer; with no answer, the normal prompt
# shows in the terminal. No dashboard open, CLAUDE_OFFICE_DISABLED=1 or CLAUDE_OFFICE_REMOTE_APPROVE=0: nothing
# happens. Deny rules and the guard hooks run before this prompt exists, so an answer here only replaces the
# click in the terminal. Never blocks: always exits 0.

[ "${CLAUDE_OFFICE_DISABLED:-0}" = 1 ] && exit 0
[ "${CLAUDE_OFFICE_REMOTE_APPROVE:-1}" = 0 ] && exit 0
command -v jq >/dev/null 2>&1 || exit 0
command -v curl >/dev/null 2>&1 || exit 0

INPUT=$(cat)
events=${CLAUDE_OFFICE_URL:-http://127.0.0.1:4317/events}
base=${events%/events}
wait=${CLAUDE_OFFICE_APPROVE_WAIT:-60}
case "$wait" in '' | *[!0-9]*) wait=60 ;; esac
[ "$wait" -le 65 ] || wait=65

# Only when someone is looking at the dashboard; otherwise the terminal prompt appears right away.
clients=$(curl -s -m 1 "$base/healthz" 2>/dev/null | jq -r '.clients // 0' 2>/dev/null)
case "$clients" in '' | *[!0-9]*) exit 0 ;; esac
[ "$clients" -gt 0 ] || exit 0

project=$(basename "${CLAUDE_PROJECT_DIR:-$PWD}")
ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
payload=$(printf '%s' "$INPUT" | jq -c --arg ts "$ts" --arg project "$project" '
  def cut: if type == "string" and length > 200 then .[0:200] + "…" else . end;
  del(.permission_suggestions)
  | if (.tool_input | type) == "object" then
      .tool_input |= (del(.content, .old_string, .new_string, .edits, .new_source)
        | with_entries(if (.key | test("^(command|sql|query|prompt)$")) then .value |= cut else . end))
    else . end
  | . + {ts: $ts, project: $project}' 2>/dev/null) || exit 0

id=$(printf '%s' "$payload" | curl -s -m 2 -H 'Content-Type: application/json' --data-binary @- \
  "$base/permissions?wait=$wait" 2>/dev/null | jq -r '.id // empty' 2>/dev/null)
[ -n "$id" ] || exit 0

decision=$(curl -s -m $((wait + 3)) "$base/permissions/$id/wait" 2>/dev/null | jq -r '.decision // empty' 2>/dev/null)
case "$decision" in
  allow)
    printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}' ;;
  deny)
    printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"The user denied this in the AI Office dashboard."}}}' ;;
esac
exit 0
