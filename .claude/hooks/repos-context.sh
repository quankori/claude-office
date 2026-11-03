#!/usr/bin/env bash
# SessionStart: find the git repos under services/, write .claude/context/repos.md, and print a short list
# (stdout is added to the session context). Never blocks: always exits 0.
#
# Whatever is copied (or linked with `make import`) into services/ works:
#   services/<repo>                       one folder per repo
#   services/<folder>/<group>/<repo>      grouped, up to 4 folders deep
#   services/ itself is a git repo        a monorepo
# Folders with their own go.mod / package.json inside a repo are listed as sub-projects.
# Symlinked folders are followed; their repos are marked "linked".

ROOT=${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}
SERVICES="$ROOT/services"
OUT="$ROOT/.claude/context/repos.md"
SKIP=(-name node_modules -o -name vendor -o -name dist -o -name build -o -name target -o -name .next)
mkdir -p "$ROOT/.claude/context" 2>/dev/null || exit 0
set -f # paths are never globbed
NL='
'
IFS=$NL # loops split on newlines only, so paths with spaces work

stack_of() { # comma-separated stack tags of one folder
  local d=$1 t=""
  [ -f "$d/go.mod" ] && t="$t,go"
  if [ -f "$d/package.json" ]; then
    if grep -q '"next"' "$d/package.json"; then
      t="$t,next"
    elif grep -q '"react"' "$d/package.json"; then
      t="$t,react"
    else
      t="$t,node"
    fi
  fi
  { [ -f "$d/pyproject.toml" ] || [ -f "$d/requirements.txt" ]; } && t="$t,python"
  { [ -f "$d/pom.xml" ] || [ -f "$d/build.gradle" ] || [ -f "$d/build.gradle.kts" ]; } && t="$t,java"
  [ -f "$d/Cargo.toml" ] && t="$t,rust"
  echo "${t#,}"
}

tidy() { sed -e 's#//*#/#g' -e 's#/$##'; } # BSD find keeps the slash of "dir/"

repos="" services_real=""
if [ -d "$SERVICES" ]; then
  services_real=$(cd "$SERVICES" && pwd -P)
  repos=$(find -L "$SERVICES/" -mindepth 1 -maxdepth 5 \( "${SKIP[@]}" \) -prune -o -name .git -print -prune 2>/dev/null |
    sed 's#/\.git$##' | tidy | sort)
fi

table="" subs="" context="" accepted="" count=0 linked_count=0
for repo in $repos; do
  nested=0 # inside a repo already listed (submodule, vendored checkout)?
  for a in $accepted; do
    case "$repo/" in "$a"/*) nested=1 ;; esac
  done
  [ "$nested" = 0 ] || continue
  accepted="$accepted$repo$NL"
  count=$((count + 1))
  path=${repo#"$ROOT"/}

  linked="" # the repo is reached through a symlink (make import): the files live in the user's own folder
  if [ "$(cd "$repo" 2>/dev/null && pwd -P)" != "$services_real/${repo#"$SERVICES"/}" ]; then
    linked=yes
    linked_count=$((linked_count + 1))
  fi

  projects=$(find "$repo/" -mindepth 2 -maxdepth 4 \( -name .git -o "${SKIP[@]}" \) -prune \
    -o \( -name go.mod -o -name package.json \) -print 2>/dev/null |
    sed 's#/[^/]*$##' | tidy | sort -u)
  tags=$(stack_of "$repo")
  for p in $projects; do tags="$tags,$(stack_of "$p")"; done
  tags=$(printf '%s\n' "$tags" | tr ',' '\n' | grep -v '^$' | sort -u | paste -sd, -)
  tags=${tags:-unknown}

  branch=$(git -C "$repo" symbolic-ref --quiet --short HEAD 2>/dev/null ||
    git -C "$repo" rev-parse --short HEAD 2>/dev/null || echo "?")
  default=$(git -C "$repo" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null || true)
  default=${default#origin/}

  table="$table| \`$path\` | $tags | $branch | ${default:-?} | ${linked:+yes} |$NL"
  context="$context- $path [$tags] on $branch${linked:+ (linked)}$NL"
  for p in $projects; do
    subs="$subs| \`${p#"$ROOT"/}\` | $(stack_of "$p") | \`$path\` |$NL"
    context="$context  - sub-project ${p#"$ROOT"/}$NL"
  done
done

{
  echo "# Repo index"
  echo
  echo "Written by \`.claude/hooks/repos-context.sh\` at every session start. Do not edit."
  echo
  if [ "$count" = 0 ]; then
    echo "No repos yet: copy your project folder (or the repos) into \`services/\` or link it with \`make import\`,"
    echo "then start a new session."
  else
    echo "Repos: $count. Run git inside the repo path. A sub-project is built and tested in its own folder"
    echo "and shares the branch of the repo that contains it."
    if [ "$linked_count" -gt 0 ]; then
      echo
      echo "**Linked** repos sit in a folder linked into \`services/\` with \`make import\`: edits land in the user's own"
      echo "folder. Grep and Glob do not enter linked folders when they search \`services/\` as a whole: search each"
      echo "repo path below instead."
    fi
    echo
    echo "| Repo path | Stack | Branch | Default | Linked |"
    echo "|---|---|---|---|---|"
    printf '%s' "$table"
    if [ -n "$subs" ]; then
      echo
      echo "## Sub-projects"
      echo
      echo "| Path | Stack | Git repo |"
      echo "|---|---|---|"
      printf '%s' "$subs"
    fi
  fi
} >"$OUT" 2>/dev/null

if [ "$count" = 0 ]; then
  echo "Workspace repos: none yet. The user adds code by copying their project folder (or the repos) into services/, or by linking it with make import."
else
  echo "Workspace repos ($count; full table: .claude/context/repos.md). Use these paths for cd/git/go/npm:"
  printf '%s' "$context" | head -n 80
  lines=$(printf '%s' "$context" | wc -l | tr -d ' ')
  [ "$lines" -le 80 ] || echo "- ... more in .claude/context/repos.md"
  [ "$linked_count" = 0 ] ||
    echo "Linked repos (make import) live in the user's own folders. Grep/Glob skip them when searching services/ as a whole: search each repo path."
fi
exit 0
