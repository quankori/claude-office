#!/usr/bin/env bash
# PreToolUse(mcp__db__.*): third line of defense for MongoDB (after the read-only user ai_readonly and
# mongodb-mcp-server --readOnly).
# - Only the db-reader subagent may call mcp__db__* tools.
# - Only the read and metadata tools in READ_TOOLS; every write, connect, export, log and Atlas tool is blocked.
# - Blocks write stages ($out, $merge) and server-side JavaScript ($where, $function, $accumulator, $code)
#   anywhere in the arguments, also inside a pipeline passed as a JSON string.
# - When in doubt, block. exit 2 + stderr = block. Written for bash 3.2+.
set -u

block() {
  printf 'guard-db: BLOCKED - %s\n' "$1" >&2
  if [ -n "${2:-}" ]; then printf 'Arguments: %s\n' "$(printf '%s' "$2" | cut -c1-300)" >&2; fi
  echo "Use one read-only find/aggregate/count/explain or a metadata tool. Do not look for a workaround; record questions you cannot answer." >&2
  exit 2
}

command -v jq >/dev/null 2>&1 || block "jq is missing, so the query cannot be checked - blocking to be safe"

INPUT=$(cat)
TOOL=$(printf '%s' "$INPUT" | jq -r '.tool_name // ""' 2>/dev/null) || block "could not read the input JSON"
AGENT=$(printf '%s' "$INPUT" | jq -r '.agent_type // ""' 2>/dev/null)

if [ "$AGENT" != "db-reader" ]; then
  block "only the db-reader subagent may use ${TOOL:-mcp__db__*} (caller: ${AGENT:-main session}). Hand data questions to db-reader."
fi

READ_TOOLS=" find aggregate count explain list-databases list-collections collection-schema collection-indexes collection-storage-size db-stats "
NAME=${TOOL#mcp__db__}
case "$READ_TOOLS" in
  *" $NAME "*) ;;
  *) block "tool not allowed: $NAME (read-only tools: $(printf '%s' "$READ_TOOLS" | sed 's/^ //; s/ $//; s/ /, /g'))" ;;
esac

ARGS=$(printf '%s' "$INPUT" | jq -c '.tool_input // {}' 2>/dev/null) || block "could not read tool_input"

# Operator names as an object key or a whole string, with or without escaped quotes ("$out" or \"$out\").
OP=$(printf '%s' "$ARGS" | grep -oE '\\?"\$(out|merge|where|function|accumulator|code)\\?"' | head -n 1 | tr -d '\\"')
case "$OP" in
  '$out' | '$merge') block "write stage not allowed: $OP" "$ARGS" ;;
  ?*) block "server-side JavaScript not allowed: $OP" "$ARGS" ;;
esac
exit 0
