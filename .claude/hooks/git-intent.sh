#!/usr/bin/env bash
# UserPromptSubmit: record which write actions the user's CURRENT message explicitly asks for.
# guard-bash.sh allows git commit / push / merge / reset / ... and `gh pr ...` only when this record says so;
# guard-mcp.sh does the same for GitLab (MRs, API commits, pipelines) and Jira/Confluence writes.
#
# - Per session and per message: every new prompt replaces the record (approval never carries over).
# - Only this hook writes the record (.claude/work/.sessions/<session>.git-intent); the model is blocked
#   from touching it (deny rule in settings.json + guard-bash.sh).
# - A negated mention ("don't push", "đừng commit", "chưa push", "không merge") does not count.
# - Typing /implement or /ship is the request for the ticket's ship step (.claude/commands/ship.md): commit and push
#   of the ticket branch, merge requests, one Jira comment. Never merge, never main/master or dev/stg/sbx/prd.
# Never blocks: always exits 0. Whatever it prints is added to Claude's context.

command -v jq >/dev/null 2>&1 || exit 0
INPUT=$(cat)
SID=$(printf '%s' "$INPUT" | jq -r '.session_id // empty' 2>/dev/null | tr -cd 'A-Za-z0-9_-')
[ -n "$SID" ] || exit 0
PROMPT=$(printf '%s' "$INPUT" | jq -r '.prompt // empty' 2>/dev/null | tr '[:upper:]' '[:lower:]')

DIR="${CLAUDE_PROJECT_DIR:-$PWD}/.claude/work/.sessions"
mkdir -p "$DIR" 2>/dev/null || exit 0
FILE="$DIR/$SID.git-intent"

# Words that cancel a request when they come up to two words before it.
NEG="(don'?t|do not|never|no|not|without|stop|không|đừng|chưa|khoan|chớ)"

negated() { # a negation word up to two words before the pattern
  printf '%s' "$PROMPT" | grep -Eq "(^|[^a-z])$NEG([[:space:]]+[^[:space:]]+){0,2}[[:space:]]*($1)"
}

asked() {
  printf '%s' "$PROMPT" | grep -Eq "$1" || return 1
  if negated "$1"; then
    return 1
  fi
  return 0
}

ops=""
grant() { ops="$ops$1
"; }

# /ticket only plans. What follows it is a key or a task description ("merge duplicate users", "reset the password
# flow"): data, not a request, so a /ticket message allows no write.
case "$(printf '%s' "$PROMPT" | sed 's/^[[:space:]]*//')" in
  /ticket | /ticket[[:space:]]*)
    rm -f "$FILE"
    exit 0 ;;
esac

case "$(printf '%s' "$PROMPT" | sed 's/^[[:space:]]*//')" in
  /implement | /implement[[:space:]]* | /ship | /ship[[:space:]]*)
    if ! negated 'commit|push|ship|merge request|(^|[^a-z0-9])(pr|mr)([^a-z0-9]|$)'; then
      grant commit
      grant push
      grant pr
      grant jira-comment
    fi ;;
esac

asked 'commit' && grant commit
asked 'amend' && grant amend
asked 'push|đẩy (code|lên|nhánh|branch)' && grant push
asked '(push|đẩy)[^.!?]*(main|master)' && grant push-main
if asked 'pull request|merge request|(^|[^a-z0-9])(pr|mr)([^a-z0-9]|$)'; then
  grant pr
  grant push
fi
asked '(gh release|(create|cut|publish|tạo) (a |bản )?release)' && grant release
asked '(^|[^a-z0-9])pull($|[^a-z0-9 ]| +[^r ])' && grant pull
asked '(^|[^a-z0-9])merge($|[^a-z0-9 ]| +[^r ])' && grant merge
asked 'rebase' && grant rebase
asked '(^|[^a-z0-9])reset' && grant reset
asked 'revert' && grant revert
asked 'cherry.?pick' && grant cherry-pick
asked '(^|[^a-z0-9])tag([^a-z0-9]|$)' && grant tag
asked 'stash' && grant stash
asked 'restore|discard|bỏ (các |hết |những )?thay đổi|hoàn tác' && grant restore
asked '(delete|remove|rename|xoá|xóa|đổi tên) (the |cái |nhánh |branch )*(branch|nhánh)|branch -[dm]' && grant branch
# Writes to Jira/Confluence and to GitLab itself (checked by guard-mcp.sh): a write verb and the system in one sentence.
JIRA_WORDS='jira|ticket|issue|confluence|wiki|trang'
JIRA_VERBS='comment|transition|update|create|assign|log work|move|close|bình luận|chuyển|cập nhật|tạo|gán|đóng|ghi chú'
asked "($JIRA_VERBS)[^.!?]*($JIRA_WORDS)|($JIRA_WORDS)[^.!?]*($JIRA_VERBS)" && grant atlassian
GITLAB_VERBS='comment|create|update|trigger|run|retry|cancel|close|label|bình luận|tạo|cập nhật|chạy|đóng|gắn'
asked "($GITLAB_VERBS)[^.!?]*gitlab|gitlab[^.!?]*($GITLAB_VERBS)" && grant gitlab

if [ -z "$ops" ]; then
  rm -f "$FILE"
  exit 0
fi

tmp="$FILE.$$"
printf '%s' "$ops" | sort -u >"$tmp" && mv "$tmp" "$FILE"
echo "git-intent: the user's current message allows these git actions: $(paste -sd, - <"$FILE"). Every other git write stays blocked, and nothing carries over to the next message."
exit 0
