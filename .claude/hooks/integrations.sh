#!/usr/bin/env bash
# SessionStart: say which company services are set up on this machine, so the flow skips the ones that are not:
# Jira and Confluence (server "atlassian"), GitLab ("gitlab"), MongoDB ("db"). A service is on when its keys in .env
# are filled in and its server is not turned off in .claude/settings.local.json (disabledMcpjsonServers).
# Only key NAMES are looked at: no value is ever printed, and Claude still cannot read .env.
# stdout is added to the session context. Never blocks: always exits 0. Written for bash 3.2+ (macOS) and Linux.

ROOT=${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}
ENV_FILE="$ROOT/.env"

filled=" " # names of the keys that have a value, parsed the way scripts/mcp-run.sh does
if [ -f "$ENV_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line#"${line%%[![:space:]]*}"}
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
    [ -n "$val" ] && filled="$filled$key "
  done <"$ENV_FILE"
fi
has() { case "$filled" in *" $1 "*) return 0 ;; esac; return 1; }

disabled=" "
if command -v jq >/dev/null 2>&1 && [ -f "$ROOT/.claude/settings.local.json" ]; then
  disabled=" $(jq -r '(.disabledMcpjsonServers // []) | join(" ")' "$ROOT/.claude/settings.local.json" 2>/dev/null) "
fi

state() { # <server> <test command...>
  local server=$1
  shift
  case "$disabled" in *" $server "*) echo "off (turned off in .claude/settings.local.json)"; return ;; esac
  if "$@"; then echo on; else echo "off (no key in .env)"; fi
}
jira() { has JIRA_URL && { has JIRA_API_TOKEN || has JIRA_PERSONAL_TOKEN; }; }
confluence() { has CONFLUENCE_URL && { has CONFLUENCE_API_TOKEN || has CONFLUENCE_PERSONAL_TOKEN; }; }
gitlab() { has GITLAB_PERSONAL_ACCESS_TOKEN; }
mongodb() { has AI_READONLY_MONGODB_URI; }

echo "Integrations on this machine: Jira $(state atlassian jira) · Confluence $(state atlassian confluence) · GitLab $(state gitlab gitlab) · MongoDB $(state db mongodb)."
echo "Off means not used here, not an error (a server connected another way, e.g. Atlassian OAuth, still counts when its tools are present): without Jira, plan local tasks with /ticket <description>; without GitLab, /ship commits and pushes but opens no merge requests; without MongoDB, DATA QUESTIONS stay open."
exit 0
