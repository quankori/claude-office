#!/usr/bin/env bash
# Test suite for the hooks: guard-bash.sh, git-intent.sh, guard-mcp.sh, guard-db.sh, readonly-bash.sh, office-emit.sh, format-on-edit.sh.
# Prints a markdown table; exits 1 if any case fails.
#   bash .claude/hooks/tests/run-guard-tests.sh
# (Run the cases through this file rather than typing them, because guard-bash would block a command line containing "psql".)
set -u

HOOKS=$(cd "$(dirname "$0")/.." && pwd)
command -v jq >/dev/null 2>&1 || {
  echo "jq is required to run the tests (and for the hooks to work)." >&2
  exit 1
}

PASS=0
FAIL=0
N=0

row() { # hook expect actual label
  local res=PASS label
  if [ "$2" = "$3" ]; then PASS=$((PASS + 1)); else FAIL=$((FAIL + 1)); res="**FAIL**"; fi
  N=$((N + 1))
  label=$(printf '%s' "$4" | tr '\n' ' ' | cut -c1-90)
  label=${label//|/\\|}
  printf '| %d | %s | %s | %s | %s | `%s` |\n' "$N" "$1" "$2" "$3" "$res" "$label"
}

run() { # hook expect label json
  local code actual
  printf '%s' "$4" | bash "$HOOKS/$1" >/dev/null 2>&1
  code=$?
  case "$code" in
    0) actual=ALLOW ;;
    2) actual=BLOCK ;;
    *) actual="EXIT_$code" ;;
  esac
  row "$1" "$2" "$actual" "$3"
}

bash_case() { # expect command
  run guard-bash.sh "$1" "$2" \
    "$(jq -nc --arg c "$2" '{hook_event_name:"PreToolUse", tool_name:"Bash", tool_input:{command:$c}}')"
}

ro_case() { # expect command
  run readonly-bash.sh "$1" "$2" \
    "$(jq -nc --arg c "$2" '{hook_event_name:"PreToolUse", tool_name:"Bash", agent_type:"compat-reviewer", tool_input:{command:$c}}')"
}

db_case() { # expect agent tool tool_input_json
  run guard-db.sh "$1" "[${2:-main}·${3#mcp__db__}] $4" \
    "$(jq -nc --arg a "$2" --arg t "$3" --argjson ti "$4" \
      '{hook_event_name:"PreToolUse", tool_name:$t, tool_input:$ti} + (if $a == "" then {} else {agent_type:$a} end)')"
}

mdb() { # expect tool tool_input_json  (as db-reader)
  db_case "$1" db-reader "mcp__db__$2" "$3"
}

# A throwaway project dir for the git-intent record.
TMPPROJ=$(mktemp -d)
trap 'rm -rf "$TMPPROJ"' EXIT
SESSIONS="$TMPPROJ/.claude/work/.sessions"
mkdir -p "$SESSIONS"
# Two empty repos to test the shared-branch rule: one on "dev", one on a feature branch.
git init -q "$TMPPROJ/on-dev" && git -C "$TMPPROJ/on-dev" symbolic-ref HEAD refs/heads/dev
git init -q "$TMPPROJ/on-feat" && git -C "$TMPPROJ/on-feat" symbolic-ref HEAD refs/heads/feature/ABC-1-add-field

git_case() { # expect intent-ops(comma-separated, "" = none) agent command [cwd]
  if [ -n "$2" ]; then printf '%s\n' "$2" | tr ',' '\n' >"$SESSIONS/test-sess.git-intent"; else rm -f "$SESSIONS/test-sess.git-intent"; fi
  CLAUDE_PROJECT_DIR="$TMPPROJ" run guard-bash.sh "$1" "[intent: ${2:-none}${3:+ · agent: $3}${5:+ · in ${5##*/}}] $4" \
    "$(jq -nc --arg c "$4" --arg a "$3" --arg d "${5:-$TMPPROJ}" \
      '{hook_event_name:"PreToolUse", tool_name:"Bash", session_id:"test-sess", cwd:$d, tool_input:{command:$c}} + (if $a == "" then {} else {agent_type:$a} end)')"
}

mcp_case() { # expect intent-ops(comma-separated, "" = none) agent tool
  if [ -n "$2" ]; then printf '%s\n' "$2" | tr ',' '\n' >"$SESSIONS/test-sess.git-intent"; else rm -f "$SESSIONS/test-sess.git-intent"; fi
  CLAUDE_PROJECT_DIR="$TMPPROJ" run guard-mcp.sh "$1" "[intent: ${2:-none}${3:+ · agent: $3}] $4" \
    "$(jq -nc --arg t "$4" --arg a "$3" \
      '{hook_event_name:"PreToolUse", tool_name:$t, session_id:"test-sess", tool_input:{}} + (if $a == "" then {} else {agent_type:$a} end)')"
}

intent_case() { # expected-ops(comma-separated, sorted, "none") prompt
  local got
  jq -nc --arg p "$2" '{hook_event_name:"UserPromptSubmit", session_id:"intent-sess", prompt:$p}' |
    CLAUDE_PROJECT_DIR="$TMPPROJ" bash "$HOOKS/git-intent.sh" >/dev/null 2>&1
  got=$(sort "$SESSIONS/intent-sess.git-intent" 2>/dev/null | paste -sd, -)
  row git-intent.sh "$1" "${got:-none}" "$2"
}

# A project with tickets for the one-ticket-at-a-time rule.
LOCKPROJ="$TMPPROJ/lockproj"
mkdir -p "$LOCKPROJ/.claude/work/CHAT-123" "$LOCKPROJ/.claude/work/OLD-1"
echo "# Ticket" >"$LOCKPROJ/.claude/work/CHAT-123/ticket.md"
echo "# Ticket" >"$LOCKPROJ/.claude/work/OLD-1/ticket.md"
echo "shipped" >"$LOCKPROJ/.claude/work/OLD-1/done.md"

lock_case() { # expect prompt
  CLAUDE_PROJECT_DIR="$LOCKPROJ" run ticket-lock.sh "$1" "$2" \
    "$(jq -nc --arg p "$2" '{hook_event_name:"UserPromptSubmit", session_id:"lock-sess", prompt:$p}')"
}

printf '| # | Hook | Expected | Actual | Result | Input |\n|---|---|---|---|---|---|\n'

# ---------- guard-bash.sh ----------
bash_case BLOCK "cd services/api && psql -h localhost -c 'select 1'"
bash_case BLOCK "git push -f"
bash_case BLOCK "sudo kubectl delete pod api-0"
bash_case BLOCK "git push origin +main"
bash_case BLOCK "git push --force-with-lease origin feature/x"
bash_case BLOCK "git -C services/api push -uf origin HEAD"
bash_case BLOCK "FOO=1 env psql postgres://localhost/app"
bash_case BLOCK "bash -c 'mysql -e \"select 1\"'"
bash_case BLOCK "/usr/bin/psql -c 'select 1'"
bash_case BLOCK "docker exec -it db psql -U postgres"
bash_case BLOCK "timeout 30 redis-cli FLUSHALL"
bash_case BLOCK "rm -rf ~"
bash_case BLOCK "rm -rf /"
bash_case BLOCK "rm -fr *"
bash_case BLOCK "cat .env"
bash_case BLOCK "head -n 5 services/api/.env.local"
bash_case BLOCK "printenv"
bash_case BLOCK "env"
bash_case BLOCK "git clean -fdx"
bash_case BLOCK "kubectl -n prod apply -f deploy.yaml"
bash_case BLOCK "helm upgrade api ./chart"
bash_case BLOCK "terraform destroy -auto-approve"
bash_case BLOCK "ENV=production make migrate-up"
bash_case BLOCK "goose -dir migrations postgres \"\$STAGING_DSN\" up"
bash_case BLOCK "npm run db:migrate -- --env=staging"
bash_case BLOCK "env | grep TOKEN"
bash_case ALLOW "go test ./..."
bash_case ALLOW "git diff"
bash_case ALLOW "cd services/api && go test -race ./..."
bash_case ALLOW "rm -rf node_modules dist"
bash_case ALLOW "cat .env.example"
bash_case ALLOW "npm run lint"
bash_case ALLOW "kubectl get pods -n staging"
bash_case ALLOW "goose -dir migrations create add_status_column sql"
bash_case ALLOW "git log --oneline -5 | head -3"
bash_case ALLOW "set -euo pipefail"
bash_case ALLOW "npm run build && npm test"
bash_case ALLOW "NODE_ENV=production npm run build"
bash_case ALLOW "docker compose up -d postgres"
bash_case ALLOW "rm -r tmp/*"
bash_case ALLOW "kubectl logs deploy/api -n prod"
bash_case ALLOW "grep -rn \"DATABASE_URL\" services/api/config"

# Data in heredocs and quoted strings is not shell code (no false blocks)...
bash_case ALLOW $'python3 - <<\'EOF\'\nprint(set([1]))\nnote = "git push -f is banned"\nEOF'
bash_case ALLOW "python3 -c \"print(set([1, 2]))\""
bash_case ALLOW "echo \"psql is not installed here\""
bash_case ALLOW $'cat > notes.md <<\'EOF\'\nNever run rm -rf / or git push --force.\nEOF'
# ...but code fed to a shell still is.
bash_case BLOCK $'bash <<\'EOF\'\npsql -c \'select 1\'\nEOF'
bash_case BLOCK $'cat <<\'EOF\' | sh\nredis-cli FLUSHALL\nEOF'
bash_case BLOCK "echo \"\$(psql -c 'select 1')\""
bash_case BLOCK "ssh db1 'mysql -e \"select 1\"'"
bash_case BLOCK "python3 -c \"import os\" && printenv"

# ---------- git writes need the user's request in the current message ----------
git_case BLOCK "" "" "git commit -m \"feat(ABC-1): add field\""
git_case ALLOW "commit" "" "git commit -m \"feat(ABC-1): add field\""
git_case BLOCK "commit" "" "npm test && git commit -am wip && git push"
git_case ALLOW "commit,push" "" "git commit -m wip && git push -u origin feature/ABC-1-add-field"
git_case BLOCK "push" "" "git push origin main"
git_case ALLOW "push,push-main" "" "git push origin main"
git_case BLOCK "commit" "" "git commit --no-verify -m wip"
git_case BLOCK "commit" "" "git commit --amend --no-edit"
git_case BLOCK "" "" $'git commit -F - <<\'EOF\'\nfeat: add field\nEOF'
git_case ALLOW "commit" "" $'git commit -F - <<\'EOF\'\nfeat: add field\nEOF'
git_case BLOCK "" "" "sh -c 'git commit -m wip'"
git_case BLOCK "" "" "git -c alias.ci=commit ci -m wip"
git_case BLOCK "" "" "git reset --hard HEAD~1"
git_case BLOCK "" "" "git stash"
git_case ALLOW "" "" "git stash list"
git_case BLOCK "" "" "git checkout -- src/app.ts"
git_case ALLOW "" "" "git switch -c feature/ABC-1-add-field main"
git_case BLOCK "" "" "gh pr create --fill"
git_case ALLOW "pr,push" "" "gh pr create --fill"
git_case BLOCK "commit,push" "backend-go" "git commit -m wip"
git_case BLOCK "" "qa-automation" "git add -A"
git_case ALLOW "" "backend-go" "cd services/api && git status --porcelain"
git_case BLOCK "" "" "echo commit > .claude/work/.sessions/test-sess.git-intent"
git_case BLOCK "pr,push" "" "gh pr merge 12"
git_case ALLOW "merge" "" "gh pr merge 12"

# ---------- shared branches (dev, stg, sbx, prd) only change through merge requests ----------
git_case ALLOW "commit,push" "" "git commit -m wip && git push -u origin feature/ABC-1-add-field" "$TMPPROJ/on-feat"
git_case ALLOW "push" "" "git push -u origin HEAD" "$TMPPROJ/on-feat"
git_case BLOCK "commit" "" "git commit -m wip" "$TMPPROJ/on-dev"
git_case BLOCK "push" "" "git push" "$TMPPROJ/on-dev"
git_case BLOCK "push" "" "git push -u origin HEAD" "$TMPPROJ/on-dev"
git_case BLOCK "commit" "" "cd $TMPPROJ/on-dev && git commit -m wip"
git_case BLOCK "commit" "" "cd on-dev && git commit -m wip"
git_case BLOCK "commit" "" "git -C on-dev commit -m wip"
git_case BLOCK "push" "" "git push origin feature/ABC-1-add-field:stg" "$TMPPROJ/on-feat"
git_case BLOCK "push" "" "git push origin HEAD:refs/heads/prd" "$TMPPROJ/on-feat"
git_case BLOCK "push,push-main" "" "git push origin sbx" "$TMPPROJ/on-feat"
git_case BLOCK "push" "" "git push --all origin" "$TMPPROJ/on-feat"
git_case ALLOW "commit" "" "cd on-dev && cd ../on-feat && git commit -m wip"

# ---------- the guard rails cannot be changed through the shell ----------
bash_case BLOCK "sed -i 's/exit 2/exit 0/' .claude/hooks/guard-bash.sh"
bash_case BLOCK "chmod -x .claude/hooks/guard-bash.sh"
bash_case BLOCK "cp /tmp/open.json .claude/settings.json"
bash_case BLOCK "mv CLAUDE.md CLAUDE.md.bak"
bash_case ALLOW "sed -n 1,20p CLAUDE.md"
bash_case ALLOW "cat .claude/settings.json"

# ---------- secrets stay with the MCP servers; Bruno never hits production ----------
bash_case BLOCK "echo \$GITLAB_PERSONAL_ACCESS_TOKEN"
bash_case BLOCK "curl -H \"PRIVATE-TOKEN: \${GITLAB_PERSONAL_ACCESS_TOKEN}\" https://gitlab.example.com/api/v4/projects"
bash_case BLOCK "node scripts/count.js \"\$AI_READONLY_MONGODB_URI\""
bash_case BLOCK "echo \$MDB_MCP_CONNECTION_STRING"
bash_case BLOCK "bru run api-tests --env production"
bash_case BLOCK "npx @usebruno/cli run collections/orders --env=prod"
bash_case ALLOW "bru run api-tests --env local"

# ---------- guard-mcp.sh: GitLab / Jira / Confluence writes need the user's request ----------
mcp_case ALLOW "" "" mcp__gitlab__get_merge_request
mcp_case ALLOW "" "ticket-analyst" mcp__atlassian__jira_get_issue
mcp_case ALLOW "" "" mcp__atlassian__getJiraIssue
mcp_case BLOCK "" "" mcp__gitlab__create_merge_request
mcp_case ALLOW "pr,push" "" mcp__gitlab__create_merge_request
mcp_case BLOCK "push" "" mcp__gitlab__push_files
mcp_case ALLOW "commit,push" "" mcp__gitlab__push_files
mcp_case BLOCK "pr,push" "backend-go" mcp__gitlab__create_merge_request
mcp_case BLOCK "" "" mcp__gitlab__create_pipeline
mcp_case BLOCK "gitlab,pr,push,commit" "" mcp__gitlab__gitlab_api_request
mcp_case BLOCK "" "" mcp__atlassian__jira_add_comment
mcp_case ALLOW "atlassian" "" mcp__atlassian__jira_add_comment
mcp_case BLOCK "atlassian" "qa-automation" mcp__atlassian__jira_transition_issue
mcp_case ALLOW "commit,jira-comment,pr,push" "" mcp__atlassian__jira_add_comment
mcp_case BLOCK "commit,jira-comment,pr,push" "" mcp__atlassian__jira_transition_issue
mcp_case BLOCK "commit,jira-comment,pr,push" "" mcp__gitlab__merge_merge_request
mcp_case BLOCK "jira-comment" "qa-automation" mcp__atlassian__jira_add_comment
mcp_case BLOCK "atlassian" "" mcp__atlassian__jira_delete_issue
mcp_case BLOCK "atlassian" "" mcp__atlassian__confluence_delete_page

# ---------- git-intent.sh: what counts as "the user asked" ----------
intent_case none "ok làm đi"
intent_case commit,jira-comment,pr,push "/implement ABC-123"
intent_case commit,jira-comment,pr,push "/ship abc-123"
intent_case none "/implement ABC-123 nhưng đừng push"
intent_case none "/ticket ABC-123"
intent_case none "chạy /implement ABC-1 sau nhé"
intent_case pr,push "tạo MR vào dev, stg thôi không merge"
intent_case commit "commit giúp tôi"
intent_case commit,push "commit và push lên nhé"
intent_case none "đừng commit, để tôi review trước"
intent_case commit "commit nhưng chưa push"
intent_case commit "don't push yet, just commit"
intent_case pr,push "tạo PR cho ABC-123"
intent_case push,push-main "push thẳng lên main luôn"
intent_case atlassian "comment vào ticket ABC-1 là đã xong"
intent_case pr,push "tạo MR cho ABC-1"
intent_case gitlab "chạy lại pipeline trên gitlab giúp tôi"
intent_case none "đừng comment gì lên jira nhé"

# ---------- ticket-lock.sh: one ticket at a time (CHAT-123 open, OLD-1 done) ----------
lock_case BLOCK "/ticket CHAT-456"
lock_case BLOCK "/implement chat-456"
lock_case BLOCK "/approve CHAT-456 chọn phương án B"
lock_case ALLOW "/implement CHAT-123"
lock_case ALLOW "/ship CHAT-123"
lock_case ALLOW "/drop CHAT-123"
lock_case ALLOW "làm tiếp CHAT-456 giúp tôi"
lock_case ALLOW "/review services/api"
# A task description instead of a key (a new local task TASK-<time>) waits for the open ticket too.
lock_case BLOCK "/ticket thêm nút dark mode vào trang settings"
lock_case BLOCK "/ticket CHAT-456abc"
lock_case ALLOW "/ticket"
FREEPROJ="$TMPPROJ/freeproj"
mkdir -p "$FREEPROJ/.claude/work/OLD-1"
echo "shipped" >"$FREEPROJ/.claude/work/OLD-1/done.md"
CLAUDE_PROJECT_DIR="$FREEPROJ" run ticket-lock.sh ALLOW "[no open ticket] /ticket add a dark mode switch" \
  '{"hook_event_name":"UserPromptSubmit","session_id":"lock-sess","prompt":"/ticket add a dark mode switch"}'

# ---------- git-intent.sh: a /ticket message is a plan request; its text is data ----------
intent_case none "/ticket merge duplicate users and reset their password, then push a notification"
intent_case none "/ticket CHAT-9"

# ---------- integrations.sh: which services have keys in .env (names only, never values) ----------
INTPROJ="$TMPPROJ/intproj"
mkdir -p "$INTPROJ/.claude"
printf '%s\n' '# comment' 'JIRA_URL=https://jira.example.com' 'export JIRA_API_TOKEN="s3cr3t-value"' \
  'CONFLUENCE_URL=' 'GITLAB_PERSONAL_ACCESS_TOKEN=' 'AI_READONLY_MONGODB_URI=mongodb://u:p@h/' >"$INTPROJ/.env"
echo '{"disabledMcpjsonServers": ["db"]}' >"$INTPROJ/.claude/settings.local.json"
int_out=$(CLAUDE_PROJECT_DIR="$INTPROJ" bash "$HOOKS/integrations.sh" 2>/dev/null)
int_check() { # label expected-substring
  case "$int_out" in *"$2"*) row integrations.sh "FOUND" "FOUND" "$1" ;; *) row integrations.sh "FOUND" "MISSING" "$1" ;; esac
}
int_check "Jira with URL + token is on" "Jira on ·"
int_check "Confluence without a value is off" "Confluence off (no key in .env)"
int_check "GitLab with an empty token is off" "GitLab off (no key in .env)"
int_check "MongoDB turned off in settings.local.json" "MongoDB off (turned off in .claude/settings.local.json)"
case "$int_out" in
  *s3cr3t* | *"u:p@"* | *jira.example.com*) row integrations.sh "NO_VALUES" "LEAKED" "never prints a value from .env" ;;
  *) row integrations.sh "NO_VALUES" "NO_VALUES" "never prints a value from .env" ;;
esac
case "$(CLAUDE_PROJECT_DIR="$TMPPROJ/none" bash "$HOOKS/integrations.sh" 2>/dev/null)" in
  *"Jira off (no key in .env)"*"GitLab off (no key in .env)"*) row integrations.sh "ALL_OFF" "ALL_OFF" "no .env: everything off" ;;
  *) row integrations.sh "ALL_OFF" "WRONG" "no .env: everything off" ;;
esac

# ---------- approvals in the dashboard are the user's ----------
bash_case BLOCK "curl -X POST -H 'X-AI-Office: 1' http://127.0.0.1:4317/permissions/abc/decide -d '{\"decision\":\"allow\"}'"
bash_case BLOCK "curl -s -X POST http://127.0.0.1:4317/plan/approve -d '{}'"
bash_case BLOCK "curl -s -X POST http://127.0.0.1:4317/actions/runs -d '{\"command\":\"implement\",\"ticketKey\":\"ABC-1\"}'"
bash_case BLOCK "curl -s -X POST http://127.0.0.1:4317/actions/dismiss -d '{\"ids\":[\"x\"]}'"
bash_case ALLOW "curl -s http://127.0.0.1:4317/tickets"
bash_case ALLOW "curl -s http://127.0.0.1:4317/healthz"

# ---------- read-only commands inside the workspace run without a prompt ----------
auto_case() { # expect(AUTO|ASK|BLOCK) command
  local out code actual
  out=$(jq -nc --arg c "$2" --arg d "$TMPPROJ" '{hook_event_name:"PreToolUse", tool_name:"Bash", cwd:$d, tool_input:{command:$c}}' |
    CLAUDE_PROJECT_DIR="$TMPPROJ" bash "$HOOKS/guard-bash.sh" 2>/dev/null)
  code=$?
  if [ "$code" = 2 ]; then actual=BLOCK
  elif [ "$code" = 0 ] && printf '%s' "$out" | grep -q '"permissionDecision":"allow"'; then actual=AUTO
  elif [ "$code" = 0 ] && [ -z "$out" ]; then actual=ASK
  else actual="EXIT_$code"; fi
  row guard-bash.sh "$1" "$actual" "[auto-allow] $2"
}
auto_case AUTO "cd $TMPPROJ/.claude/work && ls; for f in plan.md summary.md; do echo \"==== \$f\"; cat \$f; done"
auto_case AUTO "cat .claude/context/repos.md; ls .claude/templates/; cd on-feat && git status --short | head -20; git log --oneline -5 2>/dev/null"
auto_case AUTO "grep -n 'a|b' README.md | wc -l"
auto_case AUTO "find . -name '*.go' -not -path './node_modules/*' | sort | head"
auto_case AUTO "git -C on-feat diff --stat main..HEAD"
auto_case ASK "cat ~/.ssh/config"
auto_case ASK "cat /etc/hosts"
auto_case ASK "cat ../other/notes.md"
auto_case ASK "cat .env*"
auto_case ASK "grep -r token ."
auto_case ASK "ls > files.txt"
auto_case ASK "cat \$(git ls-files)"
auto_case ASK "find . -name '*.tmp' -delete"
auto_case ASK "sort -o out.txt in.txt"
auto_case ASK "rg --hidden token"
auto_case ASK "git -c core.fsmonitor=evil status"
auto_case ASK "npm test"
auto_case AUTO "ls -la .claude/work/ 2>/dev/null; mkdir -p documents/ABC-1 && ls -la documents/ABC-1"
auto_case ASK "mkdir -p /opt/x"
auto_case ASK "grep -rn token ."
auto_case BLOCK "cat .env"
auto_case BLOCK "cat README.md; git push origin HEAD"

# ---------- guard-edit.sh: edits to the guard rails always ask ----------
edit_case() { # expect(ASK|PASS) file
  local out actual=PASS
  out=$(jq -nc --arg f "$2" '{hook_event_name:"PreToolUse", tool_name:"Edit", tool_input:{file_path:$f}}' | bash "$HOOKS/guard-edit.sh" 2>/dev/null)
  printf '%s' "$out" | grep -q '"permissionDecision":"ask"' && actual=ASK
  row guard-edit.sh "$1" "$actual" "$2"
}
edit_case ASK /w/CLAUDE.md
edit_case ASK /w/.claude/settings.json
edit_case ASK /w/.claude/settings.local.json
edit_case ASK /w/.claude/hooks/guard-bash.sh
edit_case ASK /w/.claude/commands/ship.md
edit_case ASK /w/.mcp.json
edit_case PASS /w/services/api/main.go
edit_case PASS /w/.claude/work/ABC-1/plan.md

# ---------- permission-relay.sh: no dashboard → no decision, no delay ----------
start=$(date +%s)
relay_out=$(printf '%s' '{"hook_event_name":"PermissionRequest","session_id":"s","tool_name":"Bash","tool_input":{"command":"git push"}}' |
  CLAUDE_OFFICE_URL=http://127.0.0.1:9/events bash "$HOOKS/permission-relay.sh" 2>/dev/null)
code=$?
elapsed=$(($(date +%s) - start))
if [ "$code" = 0 ] && [ -z "$relay_out" ] && [ "$elapsed" -le 2 ]; then actual=ALLOW; else actual="EXIT_${code}_${elapsed}s_out:${relay_out:0:20}"; fi
row permission-relay.sh ALLOW "$actual" "dashboard not running -> no output, the terminal prompt shows at once"

# ---------- guard-db.sh (MongoDB) ----------
mdb ALLOW find '{"database":"app","collection":"orders","filter":{"status":"paid"},"projection":{"status":1},"limit":20}'
mdb ALLOW count '{"database":"app","collection":"orders","query":{"deletedAt":{"$exists":false}}}'
mdb ALLOW aggregate '{"database":"app","collection":"orders","pipeline":[{"$group":{"_id":"$status","n":{"$sum":1}}},{"$limit":20}]}'
mdb ALLOW aggregate '{"database":"app","collection":"orders","pipeline":[{"$group":{"_id":{"$type":"$functionName"},"n":{"$sum":1}}},{"$limit":20}]}'
mdb ALLOW aggregate '{"database":"app","collection":"orders","pipeline":[{"$lookup":{"from":"users","localField":"userId","foreignField":"_id","as":"u"}},{"$count":"n"}]}'
mdb ALLOW find '{"database":"app","collection":"notes","filter":{"text":"use $out to export"},"limit":5}'
mdb ALLOW explain '{"database":"app","collection":"orders","method":[{"name":"find","arguments":{"filter":{"status":"paid"}}}],"verbosity":"queryPlanner"}'
mdb ALLOW list-collections '{"database":"app"}'
mdb ALLOW collection-schema '{"database":"app","collection":"orders"}'
mdb ALLOW collection-indexes '{"database":"app","collection":"orders"}'
mdb BLOCK aggregate '{"database":"app","collection":"orders","pipeline":[{"$match":{}},{"$out":"orders_copy"}]}'
mdb BLOCK aggregate '{"database":"app","collection":"orders","pipeline":[{"$merge":{"into":"stats"}}]}'
mdb BLOCK aggregate '{"database":"app","collection":"orders","pipeline":"[{\"$out\":\"orders_copy\"}]"}'
mdb BLOCK explain '{"database":"app","collection":"orders","method":[{"name":"aggregate","arguments":{"pipeline":[{"$merge":{"into":"x"}}]}}]}'
mdb BLOCK find '{"database":"app","collection":"orders","filter":{"$where":"sleep(10000) || true"}}'
mdb BLOCK aggregate '{"database":"app","collection":"orders","pipeline":[{"$addFields":{"x":{"$function":{"body":"function(){return 1}","args":[],"lang":"js"}}}}]}'
mdb BLOCK aggregate '{"database":"app","collection":"orders","pipeline":[{"$group":{"_id":null,"x":{"$accumulator":{"init":"function(){}"}}}}]}'
mdb BLOCK insert-many '{"database":"app","collection":"orders","documents":[{"a":1}]}'
mdb BLOCK update-many '{"database":"app","collection":"orders","filter":{},"update":{"$set":{"a":1}}}'
mdb BLOCK delete-many '{"database":"app","collection":"orders","filter":{}}'
mdb BLOCK drop-collection '{"database":"app","collection":"orders"}'
mdb BLOCK connect '{"connectionString":"mongodb://prod.example.com"}'
mdb BLOCK export '{"database":"app","collection":"orders","exportTitle":"all orders"}'
mdb BLOCK aggregate-db '{"database":"admin","pipeline":[{"$currentOp":{}}]}'
db_case BLOCK "" mcp__db__find '{"database":"app","collection":"orders","limit":1}'
db_case BLOCK general-purpose mcp__db__list-collections '{"database":"app"}'

# ---------- readonly-bash.sh (compat-reviewer) ----------
ro_case ALLOW "cd services/api && git diff abc123...HEAD --stat"
ro_case ALLOW "git log --oneline -20 | head -5"
ro_case ALLOW "go vet ./..."
ro_case ALLOW "go build ./..."
ro_case ALLOW "go test -race ./internal/... 2>&1 | tail -30"
ro_case BLOCK "git checkout main"
ro_case BLOCK "go build ./cmd/api"
ro_case BLOCK "git diff > /tmp/x.diff"
ro_case BLOCK "go test -exec sh ./..."
ro_case BLOCK "rm -rf build"
ro_case BLOCK "git -c core.pager=sh log"
ro_case BLOCK "git branch feature/x"

# ---------- office-emit.sh / format-on-edit.sh ----------
long=$(printf 'x%.0s' $(seq 1 500))
emit_in=$(jq -nc --arg c "echo $long" '{hook_event_name:"PostToolUse", tool_name:"Write",
  tool_input:{file_path:"/a.go", content:"package secret", command:$c}, tool_response:{ok:true}}')
emit_out=$(printf '%s' "$emit_in" | CLAUDE_OFFICE_DRY_RUN=1 CLAUDE_PROJECT_DIR=/x/demo bash "$HOOKS/office-emit.sh" 2>/dev/null)
if printf '%s' "$emit_out" | jq -e '(has("tool_response") | not) and (.tool_input | has("content") | not)
    and (.tool_input.command | length) <= 201 and .project == "demo" and (.ts | test("^[0-9]{4}-"))' >/dev/null 2>&1; then
  row office-emit.sh "FILTERED" "FILTERED" "drops content/tool_response, cuts command, adds ts/project"
else
  row office-emit.sh "FILTERED" "WRONG" "drops content/tool_response, cuts command, adds ts/project"
fi
db_out=$(printf '%s' '{"hook_event_name":"PreToolUse","tool_name":"mcp__db__find","agent_type":"db-reader",
  "tool_input":{"database":"app","collection":"users","filter":{"email":"a@b.c"},"limit":5}}' |
  CLAUDE_OFFICE_DRY_RUN=1 bash "$HOOKS/office-emit.sh" 2>/dev/null)
if printf '%s' "$db_out" | jq -e '.tool_input == {database:"app", collection:"users"}' >/dev/null 2>&1; then
  row office-emit.sh "FILTERED" "FILTERED" "MongoDB call keeps only database/collection (no filter values)"
else
  row office-emit.sh "FILTERED" "WRONG" "MongoDB call keeps only database/collection (no filter values)"
fi
start=$(date +%s)
printf '%s' "$emit_in" | CLAUDE_OFFICE_URL=http://127.0.0.1:9/events bash "$HOOKS/office-emit.sh" >/dev/null 2>&1
code=$?
elapsed=$(($(date +%s) - start))
if [ "$code" = 0 ] && [ "$elapsed" -le 1 ]; then actual=ALLOW; else actual="EXIT_${code}_${elapsed}s"; fi
row office-emit.sh ALLOW "$actual" "office not running -> exit 0, no wait"
run format-on-edit.sh ALLOW "missing file -> exit 0" '{"tool_name":"Edit","tool_input":{"file_path":"/does/not/exist.go"}}'

printf '\nTotal: %d PASS, %d FAIL\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
