#!/usr/bin/env bash
# Sends a sample event sequence (scripts/replay/demo.jsonl) to AI Office, for demos without Claude Code.
#   tools/office/scripts/replay.sh [--speed 2] [--sessions 1|2] [--url http://127.0.0.1:4317/events]
# Needs only bash + curl.
set -euo pipefail

DIR=$(cd "$(dirname "$0")" && pwd)
SCENARIO="$DIR/replay/demo.jsonl"
URL=${CLAUDE_OFFICE_URL:-http://${OFFICE_HOST:-127.0.0.1}:${OFFICE_PORT:-4317}/events}
SPEED=1
SESSIONS=2

while [ $# -gt 0 ]; do
  case "$1" in
    --speed) SPEED=${2:?--speed needs a value}; shift 2 ;;
    --sessions) SESSIONS=${2:?--sessions needs a value}; shift 2 ;;
    --url) URL=${2:?--url needs a value}; shift 2 ;;
    -h | --help) sed -n '2,4p' "$0"; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

command -v curl >/dev/null 2>&1 || { echo "curl is required." >&2; exit 1; }
BASE=${URL%/events}
if ! curl -s -m 2 -o /dev/null "$BASE/healthz"; then
  echo "Cannot reach $BASE. Run 'make office' first." >&2
  exit 1
fi

RUN=$(date +%s)
S1="replay-$RUN-a"
S2="replay-$RUN-b"
CWD=$(cd "$DIR/../../.." && pwd)
PROJECT=$(basename "$CWD")

rooms=$S1
[ "$SESSIONS" = 1 ] || rooms="$S1, $S2"
echo "Replaying to $URL (speed x$SPEED; sessions: $rooms)"
sent=0
failed=0
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in '' | '#'*) continue ;; esac
  delay=${line%% *}
  json=${line#* }
  if [ "$SESSIONS" = 1 ] && [[ $json == *__S2__* ]]; then continue; fi

  sleep "$(awk -v ms="$delay" -v sp="$SPEED" 'BEGIN { printf "%.3f", ms / 1000 / sp }')"
  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  json=${json//__S1__/"$S1"}
  json=${json//__S2__/"$S2"}
  json=${json//__CWD__/"$CWD"}
  json=${json//__PROJECT__/"$PROJECT"}
  json=${json//__TS__/"$ts"}

  code=$(curl -s -m 2 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' --data-binary "$json" "$URL" || true)
  if [ "$code" = 204 ]; then
    sent=$((sent + 1))
    hook=${json#*\"hook_event_name\":\"}
    printf '\r  %3d events · %-20s' "$sent" "${hook%%\"*}"
  else
    failed=$((failed + 1))
    printf '\n  HTTP %s: %s\n' "${code:-?}" "${json:0:100}" >&2
  fi
done <"$SCENARIO"

printf '\nDone: %d events sent, %d failed.\n' "$sent" "$failed"
[ "$failed" -eq 0 ]
