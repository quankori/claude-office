#!/usr/bin/env bash
# PreToolUse(Bash): blocks dangerous commands that the static deny rules in settings.json miss:
# compound commands (; && || |), sudo/env/timeout/xargs..., leading VAR=..., absolute paths,
# commands hidden in bash -c '...' / eval "..." / heredocs fed to a shell, and every git write
# the user did not ask for in the current message (see git-intent.sh).
# exit 2 + stderr = block and explain to Claude; exit 0 = let the permission rules decide, except that a read-only
# command inside the workspace (see readonly_command) is allowed without a prompt (GUARD_AUTO_ALLOW_READONLY=0: off).
# Written for bash 3.2+ (macOS) and Linux.
set -u

CMD_SHORT=""

block() {
  printf 'guard-bash: BLOCKED - %s\nCommand: %s\nDo not look for a workaround; if it is really needed, ask the user to run it.\n' "$1" "$CMD_SHORT" >&2
  exit 2
}

if ! command -v jq >/dev/null 2>&1; then
  echo "guard-bash: jq is missing, so the command cannot be checked - blocking to be safe. Install jq (see README)." >&2
  exit 2
fi

INPUT=$(cat)
if ! CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty' 2>/dev/null); then
  echo "guard-bash: could not read the input JSON - blocking to be safe." >&2
  exit 2
fi
[ -z "$CMD" ] && exit 0
AGENT=$(printf '%s' "$INPUT" | jq -r '.agent_type // empty' 2>/dev/null)
SID=$(printf '%s' "$INPUT" | jq -r '.session_id // empty' 2>/dev/null | tr -cd 'A-Za-z0-9_-')
INTENT_FILE="${CLAUDE_PROJECT_DIR:-$PWD}/.claude/work/.sessions/$SID.git-intent"
CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
[ -n "$CWD" ] || CWD=$PWD
# Shared branches: never committed on or pushed to from here; changes reach them only through merge requests.
PROTECTED=" ${GUARD_PROTECTED_BRANCHES:-dev stg sbx prd} "
SEG_DIR=$CWD # follows `cd` from one command of the line to the next

CMD_SHORT=$(printf '%s' "$CMD" | tr '\n' ' ' | cut -c1-200)

# ---------------------------------------------------------------- parsing

# Commands that run text they receive as code: heredoc bodies and quoted strings given to them are checked too.
SHELL_RE='(^|[^A-Za-z0-9_.-])(bash|sh|zsh|dash|ksh|ash|fish|ssh|su|runuser|sudo|eval|source|xargs)([^A-Za-z0-9_.-]|$)|(^|[;&|( 	])[.]([ 	]|$)'
EXEC_RE='(^|[^A-Za-z0-9_.-])(bash|sh|zsh|dash|ksh|ash|fish|ssh|su|runuser|eval|watch|parallel|script|flock)([^A-Za-z0-9_.-]|$)'

# Blank out heredoc bodies, except when the heredoc's line also names a shell (bash <<EOF, cat <<EOF | sh, ssh host <<EOF).
# Data heredocs (python3 - <<EOF, cat > file <<EOF, git commit -F - <<EOF) are not shell code.
# shellcheck disable=SC2016 # awk program, not shell
HEREDOC_AWK='
{
  line = $0
  if (cur > 0) {
    cmp = line
    if (tabs[cur]) sub(/^\t+/, "", cmp)
    if (cmp == delim[cur]) {
      print ""
      if (cur < npend) cur++; else { cur = 0; npend = 0 }
      next
    }
    print (keep[cur] ? line : "")
    next
  }
  print line
  rest = line
  gsub(/<<</, "   ", rest)
  isshell = (line ~ shellre)
  while (match(rest, /<<-?[ \t]*["\047]?[A-Za-z_][A-Za-z0-9_]*/)) {
    op = substr(rest, RSTART, RLENGTH)
    rest = substr(rest, RSTART + RLENGTH)
    npend++
    tabs[npend] = (op ~ /^<<-/)
    d = op
    sub(/^<<-?[ \t]*["\047]?/, "", d)
    delim[npend] = d
    keep[npend] = isshell
  }
  if (npend > 0 && cur == 0) cur = 1
}'

# Split into one command per line on ; & | ( ) ` and newlines OUTSIDE quotes; quotes are removed, their content kept.
# $(...) and `...` start a new command even inside double quotes (the shell runs them).
# shellcheck disable=SC2016 # awk program, not shell
SPLIT_AWK='
{ buf = buf $0 "\n" }
END {
  n = length(buf); out = ""; q = ""; stack = ""
  for (i = 1; i <= n; i++) {
    c = substr(buf, i, 1)
    if (q == "\047") {
      if (c == "\047") q = ""; else out = out (c == "\n" ? " " : c)
      continue
    }
    if (q == "\"") {
      if (c == "\\") { i++; d = substr(buf, i, 1); out = out (d == "\n" ? " " : d); continue }
      if (c == "\"") { q = ""; continue }
      if (c == "`") { out = out "\n"; continue }
      if (c == "$" && substr(buf, i + 1, 1) == "(") { out = out "\n"; i++; stack = stack "d"; q = ""; continue }
      out = out (c == "\n" ? " " : c)
      continue
    }
    if (c == "\\") { i++; d = substr(buf, i, 1); out = out (d == "\n" ? " " : d); continue }
    if (c == "\047" || c == "\"") { q = c; continue }
    if (c == "$" && substr(buf, i + 1, 1) == "(") { out = out "\n"; i++; stack = stack "u"; continue }
    if (c == ")" && stack != "") {
      out = out "\n"
      top = substr(stack, length(stack), 1)
      stack = substr(stack, 1, length(stack) - 1)
      q = (top == "d") ? "\"" : ""
      continue
    }
    if (index(";|&()`\n", c) > 0) { out = out "\n"; continue }
    out = out c
  }
  print out
}'

CMD_CODE=$(printf '%s\n' "$CMD" | awk -v shellre="$SHELL_RE" "$HEREDOC_AWK")
CMD_LOWER=$(printf '%s' "$CMD_CODE" | tr '[:upper:]' '[:lower:]')

# The git-intent record is written only by the UserPromptSubmit hook.
case "$CMD" in
  *.claude/work/.sessions* | *.git-intent*) block "the git-intent record is written only by the git-intent.sh hook from the user's own message" ;;
esac

# Approving in the AI Office dashboard (permission prompts, plans) is the user's job, never Claude's.
case "$(printf '%s' "$CMD" | tr '[:upper:]' '[:lower:]')" in
  *x-ai-office* | */permissions/*/decide* | */plan/approve* | */actions/runs* | */actions/dismiss*) block "approvals and runs in the AI Office dashboard are for the user only" ;;
esac

# Secrets belong to the MCP servers (scripts/mcp-run.sh), never to a shell command.
SECRET_VAR=$(printf '%s' "$CMD_CODE" | grep -oE '\$\{?[A-Za-z_]*(TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|APIKEY|PRIVATE_KEY|CREDENTIAL|DATABASE_URI|DATABASE_URL|_DSN|MONGODB_URI|MONGO_URI|MONGO_URL|CONNECTION_STRING)[A-Za-z0-9_]*' | head -n 1)
[ -z "$SECRET_VAR" ] || block "the command reads a secret environment variable ($SECRET_VAR). Tokens are only for the MCP servers"

# ---------------------------------------------------------------- rules

is_db_cli() {
  case "$1" in
    psql | pgcli | pg_dump | pg_dumpall | pg_restore | \
      mysql | mariadb | mycli | mysqldump | mysqlsh | \
      mongo | mongosh | mongodump | mongorestore | mongoexport | mongoimport | \
      redis-cli | cqlsh | clickhouse-client) return 0 ;;
  esac
  return 1
}

# Secret files: .env*, keys, certificates, process environment.
is_secret_path() {
  local p b
  for p in "$1" "${1##*=}" "${1##*:}"; do
    p=${p#<}
    p=${p#>}
    p=${p#>}
    b=${p##*/}
    case "$b" in
      .env.example | .env.sample | .env.template | .env.dist | .env.defaults | *.pub) continue ;;
      .env | .env.* | *.pem | *.key | *.p12 | *.pfx | id_rsa | id_rsa.* | id_ed25519 | id_ed25519.* | \
        id_ecdsa | id_ecdsa.* | .pgpass | .netrc | .my.cnf) return 0 ;;
    esac
    case "$p" in
      /proc/*environ) return 0 ;;
    esac
  done
  return 1
}

# Recursive rm on /, top-level folders (/etc, /usr, /home...), ~, $HOME, *, ., ..
rm_is_dangerous() {
  local a x rec=0 tgt=0
  for a in "$@"; do
    case "$a" in
      --no-preserve-root) rec=1; tgt=1; continue ;;
      --recursive) rec=1; continue ;;
      --*) continue ;;
      -*[rR]*) rec=1; continue ;;
      -*) continue ;;
    esac
    x=$a
    while [ "${x%/}" != "$x" ]; do x=${x%/}; done
    # shellcheck disable=SC2016 # match the literal '$HOME', no expansion
    case "$x" in
      '' | '/*' | '~' | '~/*' | '*' | '.' | './*' | '..' | '../*' | \
        '$HOME' | '$HOME/*' | '${HOME}' | '${HOME}/*') tgt=1 ;;
      /*/*) ;;
      /*) tgt=1 ;;
    esac
  done
  [ "$rec" = 1 ] && [ "$tgt" = 1 ]
}

# ---- git: writes need the user's explicit request in the current message

has_intent() {
  [ -n "$SID" ] && [ -f "$INTENT_FILE" ] && grep -qx "$1" "$INTENT_FILE"
}

need_intent() { # op description
  if [ -n "$AGENT" ]; then
    block "$2: subagents never write to git. Report back; the Orchestrator asks the user"
  fi
  has_intent "$1" || block "$2: the user's current message does not ask for it. Stop, list the changed files and a suggested message, and let the user decide. Never chain git writes onto other commands"
}

is_protected() { case "$PROTECTED" in *" $1 "*) return 0 ;; esac; return 1; }

current_branch() { # dir -> checked-out branch, empty if unknown (not a repo, detached HEAD)
  [ -n "$1" ] && git -C "$1" symbolic-ref --quiet --short HEAD 2>/dev/null
}

# Read-only git: allowed for everyone, including subagents.
git_readonly() { # subcommand args...
  local sub=$1 a npos=0 listing=0
  shift
  case "$sub" in
    status | diff | log | show | blame | merge-base | rev-parse | ls-files | ls-tree | grep | describe | cat-file | \
      shortlog | rev-list | for-each-ref | show-ref | name-rev | check-ignore | count-objects | version | help) return 0 ;;
    symbolic-ref)
      for a in "$@"; do case "$a" in -*) ;; *) npos=$((npos + 1)) ;; esac; done
      [ "$npos" -le 1 ] ;;
    branch)
      for a in "$@"; do
        case "$a" in
          --show-current | --list | -l | -a | --all | -r | --remotes | -v | -vv | --contains | --merged | --no-merged) listing=1 ;;
          -*) return 1 ;;
          *) npos=$((npos + 1)) ;;
        esac
      done
      [ "$npos" -eq 0 ] || [ "$listing" = 1 ] ;;
    tag) [ $# -eq 0 ] || [ "$1" = -l ] || [ "$1" = --list ] ;;
    stash) [ "${1:-}" = list ] || [ "${1:-}" = show ] ;;
    reflog) case "${1:-}" in expire | delete) return 1 ;; esac; return 0 ;;
    worktree) [ "${1:-}" = list ] ;;
    remote) [ $# -eq 0 ] || [ "$1" = -v ] || [ "$1" = show ] || [ "$1" = get-url ] ;;
    config) case "${1:-}" in --get | --get-all | --get-regexp | --list | -l) return 0 ;; esac; return 1 ;;
    *) return 1 ;;
  esac
}

check_git() {
  local a sub dir=$SEG_DIR branch remote="" dst refs=0 want=""
  while [ $# -gt 0 ]; do
    case "$1" in
      -c)
        case "${2:-}" in alias.* | core.hookspath* | core.hooksPath*) block "git -c ${2:-} (aliases and hook overrides can hide git writes)" ;; esac
        [ $# -gt 1 ] && shift
        shift ;;
      -C)
        case "${2:-}" in
          /*) dir=$2 ;;
          *) [ -n "$dir" ] && dir="$dir/${2:-}" ;;
        esac
        [ $# -gt 1 ] && shift
        shift ;;
      --git-dir | --work-tree | --namespace | --config-env | --exec-path)
        [ $# -gt 1 ] && shift
        shift ;;
      -*) shift ;;
      *) break ;;
    esac
  done
  [ $# -eq 0 ] && return 0
  sub=$1
  shift

  # Never allowed, whoever asks: force pushes and deleting untracked files.
  case "$sub" in
    push)
      for a in "$@"; do
        case "$a" in
          --force | --force-with-lease | --force-with-lease=* | --force-if-includes | --mirror)
            block "forced git push ($a) - force push is not allowed" ;;
          --*) ;;
          -*f*) block "git push -f - force push is not allowed" ;;
          +*) block "git push with refspec $a (force) - force push is not allowed" ;;
        esac
      done ;;
    clean)
      for a in "$@"; do
        case "$a" in
          --force) block "git clean --force deletes untracked files" ;;
          --*) ;;
          -*f*) block "git clean -f deletes untracked files" ;;
        esac
      done ;;
  esac

  git_readonly "$sub" "$@" && return 0
  if [ -n "$AGENT" ]; then
    block "git $sub: subagents may only run read-only git. Report back; the Orchestrator asks the user"
  fi

  case "$sub" in
    commit | am)
      for a in "$@"; do
        case "$a" in
          --no-verify | -n) block "git commit $a skips the repo's hooks; ask the user" ;;
          --amend) need_intent amend "git commit --amend" ;;
        esac
      done
      branch=$(current_branch "$dir")
      is_protected "$branch" && block "git $sub on branch '$branch': shared branches (${PROTECTED# }) only change through merge requests. Work on the feature branch"
      need_intent commit "git $sub" ;;
    push)
      branch=$(current_branch "$dir")
      for a in "$@"; do
        if [ -n "$want" ]; then want=""; continue; fi
        case "$a" in
          --no-verify) block "git push --no-verify skips the repo's hooks; ask the user" ;;
          --delete | -d) need_intent branch "git push $a (deletes a remote branch)" ;;
          --all | --branches) block "git push $a pushes every local branch; push the one feature branch by name" ;;
          -o | --push-option | --repo | --receive-pack | --exec) want=1 ;;
          -*) ;;
          *)
            if [ -z "$remote" ]; then remote=$a; continue; fi
            refs=$((refs + 1))
            case "$a" in :*) need_intent branch "git push $a (deletes a remote branch)" ;; esac
            dst=${a#+}
            dst=${dst#*:}
            dst=${dst#refs/heads/}
            [ "$dst" = HEAD ] && dst=$branch
            is_protected "$dst" && block "git push to '$dst': shared branches (${PROTECTED# }) only change through merge requests"
            case "$dst" in main | master) has_intent push-main || block "git push to $dst: push to main/master only when the user names that branch" ;; esac ;;
        esac
      done
      if [ "$refs" = 0 ]; then # no refspec: pushes the checked-out branch
        is_protected "$branch" && block "git push from branch '$branch': shared branches (${PROTECTED# }) only change through merge requests"
        case "$branch" in main | master) has_intent push-main || block "git push from $branch: push to main/master only when the user names that branch" ;; esac
      fi
      need_intent push "git push" ;;
    pull | merge | rebase | reset | revert | cherry-pick | stash | restore | tag)
      need_intent "$sub" "git $sub" ;;
    checkout)
      for a in "$@"; do
        case "$a" in
          -- | . | -f | --force | -p | --patch | --ours | --theirs) need_intent restore "git checkout $a (discards changes)" ;;
        esac
      done ;;
    branch)
      for a in "$@"; do
        case "$a" in
          -d | -D | --delete | -m | -M | --move | -f | --force | -c | -C | --copy) need_intent branch "git branch $a" ;;
        esac
      done ;;
    config)
      case "$*" in *alias.* | *hookspath* | *hooksPath*) block "git config $* (aliases and hook overrides can hide git writes)" ;; esac ;;
    update-ref | filter-branch | filter-repo | replace | notes)
      block "git $sub rewrites refs or history; ask the user to run it" ;;
  esac
  return 0
}

# GitHub CLI: pull requests and releases are outward-facing; same rule as git writes.
check_gh() {
  local area=${1:-} action=${2:-} a
  case "$area" in
    pr)
      case "$action" in
        merge) need_intent merge "gh pr merge" ;;
        create | close | reopen | edit | ready | comment | review) need_intent pr "gh pr $action" ;;
      esac ;;
    release)
      case "$action" in
        create | delete | edit | upload) need_intent release "gh release $action" ;;
      esac ;;
    issue)
      case "$action" in
        create | close | reopen | edit | comment | delete) block "gh issue $action writes to GitHub; ask the user" ;;
      esac ;;
    repo)
      case "$action" in
        create | delete | edit | rename | archive | fork) block "gh repo $action; ask the user" ;;
      esac ;;
    api)
      for a in "$@"; do
        case "$a" in
          -X | --method | -f | -F | --field | --raw-field | --input) block "gh api with $a can write to GitHub; ask the user" ;;
        esac
      done ;;
  esac
  return 0
}

check_infra() { # $1 = tool, the rest are its arguments
  local tool=$1 a seen_state=0 seen_ws=0 seen_stack=0
  shift
  for a in "$@"; do
    case "$tool" in
      kubectl | oc)
        case "$a" in
          apply | create | delete | replace | patch | edit | scale | autoscale | rollout | label | annotate | \
            taint | drain | cordon | uncordon | set | expose | run | exec | cp | debug | attach)
            block "$tool $a (writes to / runs on the cluster)" ;;
        esac ;;
      helm)
        case "$a" in
          install | upgrade | uninstall | delete | del | un | rollback) block "helm $a (writes to the cluster)" ;;
        esac ;;
      terraform | tofu | terragrunt)
        case "$a" in
          apply | destroy | import | taint | untaint | force-unlock) block "$tool $a (changes infrastructure)" ;;
          state) seen_state=1 ;;
          workspace) seen_ws=1 ;;
          rm | mv | push | replace-provider) [ "$seen_state" = 1 ] && block "$tool state $a (writes state)" ;;
          delete) [ "$seen_ws" = 1 ] && block "$tool workspace delete" ;;
        esac ;;
      pulumi)
        case "$a" in
          up | update | destroy | import | refresh | cancel) block "pulumi $a (changes infrastructure)" ;;
          stack) seen_stack=1 ;;
          rm) [ "$seen_stack" = 1 ] && block "pulumi stack rm" ;;
        esac ;;
    esac
  done
  return 0
}

is_migration_runner() {
  case "$1" in
    migrate | goose | atlas | flyway | liquibase | dbmate | sql-migrate | tern | alembic | prisma | knex | \
      sequelize | typeorm | sqlx | soda | make | task | just | go | npm | npx | pnpm | yarn | bunx | bun) return 0 ;;
  esac
  return 1
}

is_prod_env() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | grep -Eq '(^|[^a-z])(prod|production|prd|live)([^a-z]|$)'
}

check_segment() {
  local w argful c a seg_lower prev
  [ -n "$1" ] || return 0
  set -f
  # shellcheck disable=SC2086 # word splitting is intended
  set -- $1
  set +f

  # Skip VAR=..., wrappers (sudo, env, timeout, xargs...) and their options.
  while [ $# -gt 0 ]; do
    w=$1
    case "$w" in
      [A-Za-z_]*=*) shift; continue ;;
    esac
    argful=""
    case "$w" in
      sudo) argful=" -u -g -C -D -p -r -t -U -T -R -h " ;;
      doas) argful=" -u -C " ;;
      env) argful=" -u -C -S " ;;
      nice) argful=" -n " ;;
      ionice) argful=" -c -n -p " ;;
      timeout) argful=" -s -k " ;;
      stdbuf) argful=" -i -o -e " ;;
      xargs) argful=" -a -d -E -I -L -n -P -s " ;;
      watch) argful=" -n " ;;
      time) argful=" -f -o " ;;
      exec) argful=" -a " ;;
      command | builtin | nohup | setsid | unbuffer | eval | '!' | '{' | '}' | then | do | else | if | while | until) ;;
      *) break ;;
    esac
    shift
    while [ $# -gt 0 ]; do
      case "$1" in
        --) shift; break ;;
        -*)
          case "$argful" in *" $1 "*) [ $# -gt 1 ] && shift ;; esac
          shift ;;
        [A-Za-z_]*=*)
          if [ "$w" = env ]; then shift; else break; fi ;;
        *) break ;;
      esac
    done
    if [ "$w" = timeout ] && [ $# -gt 0 ]; then shift; fi # the duration
    if [ "$w" = env ] && [ $# -eq 0 ]; then block "env without arguments prints the whole environment"; fi
  done
  [ $# -eq 0 ] && return 0

  c=${1##*/}
  c=${c#\\}
  shift

  if [ "$c" = cd ]; then
    while [ $# -gt 0 ]; do case "$1" in -?*) shift ;; *) break ;; esac; done
    case "${1:-}" in
      '' | '~') SEG_DIR=$HOME ;;
      '~/'*) SEG_DIR="$HOME/${1#'~/'}" ;;
      /*) SEG_DIR=$1 ;;
      -) SEG_DIR="" ;;
      *) [ -n "$SEG_DIR" ] && SEG_DIR="$SEG_DIR/$1" ;;
    esac
    return 0
  fi

  # 1. DB CLIs (also through ssh/docker/kubectl/bash/find)
  is_db_cli "$c" && block "no DB CLIs ($c). For numbers, ask the db-reader subagent."
  case "$c" in
    ssh | docker | podman | nerdctl | docker-compose | kubectl | oc | bash | sh | zsh | dash | find | su | runuser)
      for a in "$@"; do
        is_db_cli "${a##*/}" && block "no DB CLIs (${a##*/} via $c). For numbers, ask the db-reader subagent."
      done ;;
  esac

  # 2. Printing the environment
  case "$c" in
    printenv) block "printenv prints environment variables (may contain secrets)" ;;
    set) [ $# -eq 0 ] && block "set without arguments prints every variable" ;;
    export | declare | typeset)
      [ $# -eq 0 ] && block "$c without arguments prints environment variables"
      if [ $# -eq 1 ]; then
        case "$1" in -p | -x | -px | -xp) block "$c $1 prints environment variables" ;; esac
      fi ;;
    compgen) case "${1:-}" in -e | -v) block "compgen $1 lists environment variables" ;; esac ;;
  esac

  # 3. git and the GitHub CLI
  [ "$c" = git ] && check_git "$@"
  [ "$c" = gh ] && check_gh "$@"

  # 4. rm -r on / ~ * ...
  [ "$c" = rm ] && rm_is_dangerous "$@" && block "recursive rm on root/home/wildcard"

  # 5. kubectl/helm/terraform/pulumi writes
  case "$c" in kubectl | oc | helm | terraform | tofu | terragrunt | pulumi) check_infra "$c" "$@" ;; esac

  # 6. Migrations against prod/staging
  if is_migration_runner "$c"; then
    seg_lower=$(printf '%s ' "$c" "$@" | tr '[:upper:]' '[:lower:]')
    if printf ' %s ' "$seg_lower" | grep -Eq '[^a-z0-9_](migrat[a-z_:-]*|goose|atlas|flyway|liquibase|dbmate|alembic|tern)([^a-z0-9_]|$)' &&
      printf ' %s ' "$CMD_LOWER" | grep -Eq '[^a-z0-9](prod|production|prd|staging|stg)([^a-z0-9]|$)'; then
      block "running migrations against prod/staging"
    fi
  fi

  # 7. Reading secret files
  case "$c" in
    ls | stat | test | '[' | '[[' | file | touch | chmod) ;;
    *)
      for a in "$@"; do
        is_secret_path "$a" && block "no reading/copying secret files ($a)"
      done ;;
  esac

  # 8. Bruno (bru run): never fire a collection's requests at production.
  if [ "$c" = bru ] || printf '%s\n' "$@" | grep -Eq '^@usebruno/cli(@.*)?$'; then
    prev=""
    for a in "$@"; do
      case "$prev" in --env | --env-file) is_prod_env "$a" && block "bru with environment '$a': no API calls against production; ask the user" ;; esac
      case "$a" in --env=* | --env-file=*) is_prod_env "${a#*=}" && block "bru $a: no API calls against production; ask the user" ;; esac
      prev=$a
    done
  fi

  # 9. The guard rails themselves: change them with the Edit tool (which asks the user), never through the shell.
  case "$c" in
    tee | cp | mv | install | ln | truncate | dd | rm | chmod | chown | sed | perl)
      if { [ "$c" != sed ] && [ "$c" != perl ]; } || printf '%s\n' "$@" | grep -q '^-i'; then
        for a in "$@"; do
          case "${a##*=}" in
            CLAUDE.md | */CLAUDE.md | *.claude/settings*.json | *.claude/hooks/* | *.claude/agents/* | \
              *.claude/commands/* | .mcp.json | */.mcp.json)
              block "changing the guard rails ($a) through the shell. Use the Edit tool so the user can approve the change" ;;
          esac
        done
      fi ;;
  esac
  return 0
}

# ---------------------------------------------------------------- read-only commands: no prompt

# A read-only command inside the workspace (cat, ls, grep, find, git log...) is allowed without a permission prompt,
# so the user is not called back for every look at a file. Anything that could write, run other programs, read
# outside the workspace or read hidden files (.env*) goes through the permission rules as before.
WS=${CLAUDE_PROJECT_DIR:-}

inside_ws() { case "$1" in "$WS" | "$WS"/*) return 0 ;; esac; return 1; }

path_ok() { # one argument
  local t=${1#*=} part
  case "$t" in
    '~' | '~/'* | *'$HOME'* | *'${HOME}'* | *'${!'*) return 1 ;;
    .. | ../* | */../* | */..) return 1 ;;
    /dev/null | /tmp/*) return 0 ;;
    /*) inside_ws "$t" || return 1 ;;
  esac
  # A glob that can match hidden files (.env*, .*) could read secrets.
  set -f
  for part in $(printf '%s' "$t" | tr '/' ' '); do
    case "$part" in
      . | ..) ;;
      .*[*?[]* | .[*?[]*) set +f; return 1 ;;
    esac
  done
  set +f
  return 0
}

readonly_git() {
  local sub a
  while [ $# -gt 0 ]; do
    case "$1" in
      -C) path_ok "${2:-}" || return 1; shift 2 ;;
      --no-pager | -P) shift ;;
      -*) return 1 ;; # -c, --git-dir, --exec-path...: config that could run programs
      *) break ;;
    esac
  done
  [ $# -gt 0 ] || return 1
  sub=$1
  shift
  [ "$sub" = help ] && return 1
  for a in "$@"; do
    case "$a" in --output | --output=* | --ext-diff | --textconv | -O* | --open-files-in-pager*) return 1 ;; esac
  done
  git_readonly "$sub" "$@"
}

readonly_segment() { # one command, quotes removed
  local c a files=0
  set -f
  # shellcheck disable=SC2086 # word splitting is intended
  set -- $1
  set +f
  while [ $# -gt 0 ]; do
    case "$1" in
      [A-Za-z_]*=*) path_ok "$1" || return 1; shift ;;
      '!' | '{' | '}' | then | do | done | else | elif | fi | if | while | until) shift ;;
      *) break ;;
    esac
  done
  [ $# -eq 0 ] && return 0
  c=$1
  shift
  for a in "$@"; do path_ok "$a" || return 1; done
  case "$c" in
    */*) return 1 ;;
    for | cd | pwd | ls | cat | head | tail | wc | cut | tr | nl | column | comm | cmp | diff | file | stat | du | df | \
      tree | basename | dirname | realpath | readlink | echo | printf | true | false | test | '[' | '[[' | ']]' | \
      which | type | whoami | id | uname | sleep | read) ;;
    grep | egrep | fgrep)
      for a in "$@"; do
        case "$a" in
          --recursive | --dereference-recursive) return 1 ;;
          --*) ;;
          -*[rR]*) return 1 ;; # recursive grep would read .env files too
        esac
      done ;;
    rg)
      for a in "$@"; do
        case "$a" in
          --pre | --pre=* | --hidden | --no-ignore* | --follow | --search-zip) return 1 ;;
          --*) ;;
          -*[uzL]*) return 1 ;;
        esac
      done ;;
    sort)
      for a in "$@"; do case "$a" in -o* | --output* | --compress-program*) return 1 ;; esac; done ;;
    uniq)
      for a in "$@"; do case "$a" in -*) ;; *) files=$((files + 1)) ;; esac; done
      [ "$files" -le 1 ] || return 1 ;; # a second file name is where uniq writes
    find)
      for a in "$@"; do
        case "$a" in -exec | -execdir | -ok | -okdir | -delete | -fprint | -fprint0 | -fprintf | -fls) return 1 ;; esac
      done ;;
    date)
      for a in "$@"; do case "$a" in -s | --set | --set=*) return 1 ;; esac; done ;;
    mkdir) ;; # only creates folders, and path_ok keeps them inside the workspace (/ticket makes documents/<KEY>)
    jq)
      for a in "$@"; do case "$a" in *env* | *ENV*) return 1 ;; esac; done ;; # jq's env prints variables
    command) [ "${1:-}" = -v ] || [ "${1:-}" = -V ] || return 1 ;;
    git) readonly_git "$@" || return 1 ;;
    go) case "${1:-}" in version | list | doc) ;; *) return 1 ;; esac ;;
    *) return 1 ;;
  esac
  return 0
}

readonly_command() {
  local rest seg
  [ "${GUARD_AUTO_ALLOW_READONLY:-1}" = 1 ] && [ -n "$WS" ] && inside_ws "$CWD" || return 1
  # Output thrown away or merged is fine; any other redirect, substitution or background job asks as usual.
  rest=$(printf '%s' "$CMD" | sed -e 's#[0-9&]*>[[:space:]]*/dev/null##g' -e 's#[0-9]*>&[0-9]##g')
  case "$rest" in *'`'* | *'$('* | *'>'* | *'<'*) return 1 ;; esac
  case "$(printf '%s' "$rest" | sed -e 's/&&//g')" in *'&'*) return 1 ;; esac
  printf '%s' "$CMD_CODE" | grep -Eq "$EXEC_RE" && return 1
  while IFS= read -r seg; do
    readonly_segment "$seg" || return 1
  done <<EOF
$(printf '%s\n' "$rest" | awk "$SPLIT_AWK")
EOF
}

run_checks() {
  local seg
  SEG_DIR=$CWD
  while IFS= read -r seg; do
    check_segment "$seg"
  done <<EOF
$1
EOF
}

# Pass 1: quote-aware split -> each command with its real arguments.
run_checks "$(printf '%s\n' "$CMD_CODE" | awk "$SPLIT_AWK")"

# Pass 2 (only when something runs strings as code: bash -c, sh -c, eval, ssh, su -c, watch...):
# split inside quotes too, so commands hidden in those strings are checked as well.
if printf '%s' "$CMD_CODE" | grep -Eq "$EXEC_RE"; then
  SEPS=';|&()`'
  run_checks "$(printf '%s\n' "$CMD_CODE" | tr "$SEPS\"'" '[\n*]')"
fi

if readonly_command; then
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","permissionDecisionReason":"guard-bash: read-only command inside the workspace"}}'
fi
exit 0
