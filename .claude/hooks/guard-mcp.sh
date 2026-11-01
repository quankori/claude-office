#!/usr/bin/env bash
# PreToolUse(mcp__gitlab__.* | mcp__atlassian__.*): writes to GitLab, Jira and Confluence follow the same rule as
# git writes: only when the user's current message asks for them (git-intent.sh), never from a subagent.
# Reads pass. The servers expose writes so /ship can open merge requests and comment on the ticket
# (GitLab runs in "modify" mode: no delete tools); this hook decides which writes may run.
# GitLab file/branch writes are commits made through the API, so they need the commit AND push requests.
# Deleting in Jira/Confluence and merging are never granted by /implement or /ship.
# exit 2 + stderr = block.
set -u

block() {
  printf 'guard-mcp: BLOCKED - %s\nDo not look for a workaround; ask the user.\n' "$1" >&2
  exit 2
}

command -v jq >/dev/null 2>&1 || block "jq is missing, so the call cannot be checked"
INPUT=$(cat)
TOOL=$(printf '%s' "$INPUT" | jq -r '.tool_name // empty' 2>/dev/null)
AGENT=$(printf '%s' "$INPUT" | jq -r '.agent_type // empty' 2>/dev/null)
SID=$(printf '%s' "$INPUT" | jq -r '.session_id // empty' 2>/dev/null | tr -cd 'A-Za-z0-9_-')
INTENT_FILE="${CLAUDE_PROJECT_DIR:-$PWD}/.claude/work/.sessions/$SID.git-intent"

rest=${TOOL#mcp__}
server=${rest%%__*}
name=${rest#*__}

# Reads, and downloads of attachments/artifacts, pass. Covers mcp-atlassian, the official Atlassian remote
# server (camelCase names), and @zereight/mcp-gitlab.
case "$server:$name" in
  atlassian:jira_get_* | atlassian:jira_search* | atlassian:jira_batch_get_* | atlassian:jira_download_* | \
    atlassian:confluence_get_* | atlassian:confluence_search* | atlassian:confluence_list_* | \
    atlassian:confluence_check_* | atlassian:confluence_download_* | \
    atlassian:get* | atlassian:search* | atlassian:fetch* | atlassian:lookup* | atlassian:atlassianUserInfo | \
    gitlab:get_* | gitlab:list_* | gitlab:search_* | gitlab:mr_discussions | gitlab:my_issues | gitlab:whoami | \
    gitlab:health_check | gitlab:verify_namespace | gitlab:validate_* | gitlab:wait_for_* | gitlab:download_* | \
    gitlab:orbit_* | gitlab:discover_tools | gitlab:help)
    exit 0 ;;
esac

[ -z "$AGENT" ] || block "$TOOL: subagents never write to GitLab, Jira or Confluence. Report back; the Orchestrator asks the user"

has_intent() {
  [ -n "$SID" ] && [ -f "$INTENT_FILE" ] && grep -qx "$1" "$INTENT_FILE"
}

need() { # every listed request must be in the user's current message
  local op
  for op in "$@"; do
    has_intent "$op" || block "$TOOL: the user's current message does not ask for it (needs: $*). Stop and ask the user"
  done
  exit 0
}

case "$server:$name" in
  gitlab:create_merge_request | gitlab:update_merge_request) need pr ;;
  gitlab:merge_merge_request | gitlab:rebase_merge_request | gitlab:approve_merge_request | gitlab:unapprove_merge_request) need merge ;;
  gitlab:push_files | gitlab:create_or_update_file) need commit push ;;
  gitlab:create_branch) need push ;;
  gitlab:delete_branch | gitlab:protect_branch | gitlab:unprotect_branch | gitlab:update_protected_branch | gitlab:update_default_branch) need branch ;;
  gitlab:create_tag | gitlab:delete_tag | gitlab:protect_tag | gitlab:unprotect_tag) need tag ;;
  gitlab:execute_graphql | gitlab:gitlab_api_request) block "$TOOL can change anything on GitLab; ask the user to do it" ;;
  gitlab:*) need gitlab ;;
  atlassian:*delete* | atlassian:*remove*) block "$TOOL deletes data in Jira/Confluence; ask the user to do it" ;;
  atlassian:jira_add_comment | atlassian:addCommentToJiraIssue)
    has_intent jira-comment && exit 0 # granted by /implement and /ship for the result comment
    need atlassian ;;
  atlassian:*) need atlassian ;;
esac
exit 0
