#!/usr/bin/env bash
# Sends Claude Code events to the AI Office dashboard: POST JSON to ${CLAUDE_OFFICE_URL:-http://127.0.0.1:4317/events}.
# - Drops code content (content/old_string/new_string/edits/new_source) and tool_response.
# - Cuts command/sql/query/prompt/message/error_details to 200 characters; adds ts and project.
# - MongoDB calls (mcp__db__*) keep only database and collection: filters and pipelines can hold data values.
# - curl runs in the background with a 1s timeout; if the office is not running, nothing happens. Disable with CLAUDE_OFFICE_DISABLED=1.
# - CLAUDE_OFFICE_DRY_RUN=1: print the payload to stdout instead of sending it.
# Never blocks: always exits 0.

[ "${CLAUDE_OFFICE_DISABLED:-0}" = 1 ] && exit 0
command -v jq >/dev/null 2>&1 || exit 0
command -v curl >/dev/null 2>&1 || exit 0

url=${CLAUDE_OFFICE_URL:-http://127.0.0.1:4317/events}
ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
project=$(basename "${CLAUDE_PROJECT_DIR:-$PWD}")

payload=$(jq -c --arg ts "$ts" --arg project "$project" '
  def cut: if type == "string" and length > 200 then .[0:200] + "…" else . end;
  def cutall: if type == "array" then map(cut) else cut end;
  del(.tool_response)
  | if (.tool_input | type) == "object" then
      .tool_input |= (
        del(.content, .old_string, .new_string, .edits, .new_source)
        | with_entries(
            if (.key | test("^(command|sql|query|queries|prompt|statement|statements)$"))
            then .value |= cutall else . end))
    else . end
  | if ((.tool_name // "") | startswith("mcp__db__")) and ((.tool_input | type) == "object") then
      .tool_input |= with_entries(select(.key == "database" or .key == "collection"))
    else . end
  | if has("prompt") then .prompt |= cut else . end
  | if has("message") then .message |= cut else . end
  | if has("last_assistant_message") then .last_assistant_message |= cut else . end
  | if has("error_details") then .error_details |= (if type == "string" then cut else tostring | cut end) else . end
  | . + {ts: $ts, project: $project}
' 2>/dev/null) || exit 0
[ -n "$payload" ] || exit 0

# Inspect the payload without sending it (used by tests/run-guard-tests.sh)
if [ "${CLAUDE_OFFICE_DRY_RUN:-0}" = 1 ]; then
  printf '%s\n' "$payload"
  exit 0
fi

(printf '%s' "$payload" | curl -s -m 1 -o /dev/null -H 'Content-Type: application/json' --data-binary @- "$url") \
  </dev/null >/dev/null 2>&1 &
exit 0
