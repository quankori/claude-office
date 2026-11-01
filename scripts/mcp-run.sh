#!/usr/bin/env bash
# Start an MCP server with the values from the workspace's .env, so tokens reach the server only.
# Claude Code itself (and its Bash tool) never gets them, and it works no matter how Claude was launched
# (terminal, VS Code, desktop app).
#
#   scripts/mcp-run.sh [--map TARGET=SOURCE]... [--need VAR] [--need-any VAR1,VAR2] -- <command> [args...]
#
#   --map TARGET=SOURCE   export TARGET from the .env value of SOURCE (e.g. MDB_MCP_CONNECTION_STRING=AI_READONLY_MONGODB_URI)
#   --need VAR            fail with a clear message when VAR is empty
#   --need-any A,B        fail unless at least one of A, B is set
#
# Values in .env override the defaults set in .mcp.json "env"; empty values keep the default.
# .env is parsed as KEY=VALUE lines (optional "export ", optional quotes); nothing in it is executed.
# This script must never write to stdout: stdout is the MCP protocol channel.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
ENV_FILE="$ROOT/.env"

maps=() needs=() need_any=()
while [ $# -gt 0 ]; do
  case "$1" in
    --map) maps+=("$2"); shift 2 ;;
    --need) needs+=("$2"); shift 2 ;;
    --need-any) need_any+=("$2"); shift 2 ;;
    --) shift; break ;;
    *) break ;;
  esac
done
[ $# -gt 0 ] || { echo "mcp-run: no server command given" >&2; exit 2; }

if [ -f "$ENV_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line#"${line%%[![:space:]]*}"}   # trim leading spaces
    case "$line" in '' | '#'*) continue ;; esac
    line=${line#export }
    key=${line%%=*}
    val=${line#*=}
    [ "$key" != "$line" ] || continue
    case "$key" in '' | *[!A-Za-z0-9_]*) continue ;; esac
    case "$val" in
      \"*\") val=${val#\"}; val=${val%\"} ;;
      \'*\') val=${val#\'}; val=${val%\'} ;;
    esac
    [ -n "$val" ] && export "$key=$val"
  done <"$ENV_FILE"
fi

for m in ${maps[@]+"${maps[@]}"}; do
  target=${m%%=*}
  source=${m#*=}
  if [ -n "${!source:-}" ]; then export "$target=${!source}"; fi
done

for v in ${needs[@]+"${needs[@]}"}; do
  if [ -z "${!v:-}" ]; then
    echo "mcp-run: $v is empty. Set it in $ENV_FILE (see env.example), then reconnect with /mcp." >&2
    exit 1
  fi
done
for group in ${need_any[@]+"${need_any[@]}"}; do
  ok=0
  for v in ${group//,/ }; do [ -n "${!v:-}" ] && ok=1; done
  if [ "$ok" = 0 ]; then
    echo "mcp-run: none of ${group//,/, } is set. Set one in $ENV_FILE (see env.example), then reconnect with /mcp." >&2
    exit 1
  fi
done

# GUI apps (VS Code, the desktop app) may start with a short PATH: add the usual install locations.
PATH="$PATH:$HOME/.local/bin:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin"
export PATH

exec "$@"
