#!/usr/bin/env bash
# PreToolUse(Bash) in compat-reviewer's frontmatter: only allowlisted read-only commands.
# Allowed -> print permissionDecision "allow" (no permission prompt, even for "cd services/x && git ...").
# Anything else -> exit 2. guard-bash.sh (the settings.json hook) still runs alongside and may block more.
set -u

deny() {
  printf 'readonly-bash: BLOCKED - %s\n' "$1" >&2
  echo "compat-reviewer may only run: cd; git diff|log|show|blame|merge-base|rev-parse|status|ls-files|symbolic-ref|branch --show-current; go build ./...|vet|test|list; head|tail|grep|wc|sort|uniq|cat|ls|pwd. No redirects, \$(...), or background jobs." >&2
  exit 2
}

command -v jq >/dev/null 2>&1 || deny "jq is missing"
CMD=$(jq -r '.tool_input.command // empty' 2>/dev/null) || deny "could not read the input JSON"
[ -n "$CMD" ] || deny "empty command"

# Drop harmless redirects, then reject any remaining redirect / command substitution / background job.
REST=$(printf '%s' "$CMD" | sed -e 's#[0-9&]*>[[:space:]]*/dev/null##g' -e 's#2>&1##g' -e 's/&&/;/g' -e 's/||/;/g')
case "$REST" in
  *'`'* | *'$('* | *'>'* | *'<'* | *'&'*) deny "redirect, command substitution or background job" ;;
esac

check_git() {
  local a sub npos=0
  while [ $# -gt 0 ]; do
    case "$1" in
      -C) [ $# -gt 1 ] || deny "git -C without a path"; shift 2 ;;
      --no-pager | -P) shift ;;
      -*) deny "git global option not allowed: $1" ;;
      *) break ;;
    esac
  done
  [ $# -gt 0 ] || deny "git without a subcommand"
  sub=$1
  shift
  case "$sub" in
    diff | log | show | blame | merge-base | rev-parse | status | ls-files)
      for a in "$@"; do
        case "$a" in
          --output | --output=* | --ext-diff | --textconv) deny "git $sub $a can write files or run external programs" ;;
        esac
      done ;;
    symbolic-ref)
      for a in "$@"; do
        case "$a" in
          --short | -q | --quiet) ;;
          -*) deny "git symbolic-ref $a" ;;
          *) npos=$((npos + 1)) ;;
        esac
      done
      [ "$npos" -le 1 ] || deny "git symbolic-ref with 2 arguments writes a ref" ;;
    branch)
      for a in "$@"; do
        case "$a" in
          --show-current | -a | --all | -r | --remotes | --list | -v | -vv) ;;
          *) deny "git branch $a" ;;
        esac
      done ;;
    *) deny "git $sub" ;;
  esac
}

check_go() {
  local sub a want_arg="" devnull=0 pkgs=0 nondots=0
  [ $# -gt 0 ] || deny "go without a subcommand"
  sub=$1
  shift
  case "$sub" in
    build | vet | test | list | version) ;;
    *) deny "go $sub" ;;
  esac
  for a in "$@"; do
    if [ "$want_arg" = o ]; then
      [ "$a" = /dev/null ] || deny "go $sub -o may only point to /dev/null"
      devnull=1
      want_arg=""
      continue
    fi
    case "$a" in
      -o) want_arg=o ;;
      -o=/dev/null) devnull=1 ;;
      -o=*) deny "go $sub -o may only point to /dev/null" ;;
      -exec | -exec=* | -toolexec | -toolexec=* | -vettool | -vettool=* | -c | \
        -coverprofile* | -cpuprofile* | -memprofile* | -blockprofile* | -mutexprofile* | -trace* | -outputdir*)
        deny "go $sub $a can write files or run external programs" ;;
      -*) ;;
      *)
        pkgs=$((pkgs + 1))
        case "$a" in *...) ;; *) nondots=$((nondots + 1)) ;; esac ;;
    esac
  done
  if [ "$sub" = build ] && [ "$devnull" = 0 ] && { [ "$pkgs" -eq 0 ] || [ "$nondots" -gt 0 ]; }; then
    deny "go build may write a binary into the repo; use 'go build ./...' or 'go build -o /dev/null <pkg>'"
  fi
}

check_segment() {
  local c a
  set -f
  # shellcheck disable=SC2086 # word splitting is intended
  set -- $1
  set +f
  [ $# -gt 0 ] || return 0
  c=$1
  shift
  case "$c" in
    cd) [ $# -le 1 ] || deny "cd with several arguments" ;;
    pwd | ls | cat | head | tail | wc | uniq | grep) ;;
    sort)
      for a in "$@"; do
        case "$a" in -o* | --output*) deny "sort -o writes a file" ;; esac
      done ;;
    git) check_git "$@" ;;
    go) check_go "$@" ;;
    *) deny "command not in the allowlist: $c" ;;
  esac
}

while IFS= read -r seg; do
  check_segment "$seg"
done <<EOF
$(printf '%s\n' "$REST" | tr ';|' '\n\n')
EOF

printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","permissionDecisionReason":"compat-reviewer: allowlisted read-only command"}}'
exit 0
