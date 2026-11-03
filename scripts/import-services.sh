#!/usr/bin/env bash
# make import: link folders with your code into services/ instead of copying them.
#
#   make import                            asks for paths: run `pwd` in the folder and paste the output
#   make import SRC=~/work/acme            no prompt
#   make import SRC=~/work/acme NAME=acme2 link under another name
#
# Each folder becomes the symlink services/<name> -> <folder>, so Claude works in the original folder (same
# files, same branches) and there is no second copy to keep in sync. The folder is also added to
# permissions.additionalDirectories in .claude/settings.local.json (personal, gitignored), so edits there do not
# ask for permission as files outside the workspace. Remove a link with `unlink services/<name>`: it deletes only
# the link, never the folder.

set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
SERVICES="$ROOT/services"
LOCAL_SETTINGS="$ROOT/.claude/settings.local.json"
SKIP=(-name node_modules -o -name vendor -o -name dist -o -name build -o -name target -o -name .next)

NAME=""
SOURCES=()
while [ $# -gt 0 ]; do
  case "$1" in
    --name) NAME=${2:-}; shift 2 ;;
    *) SOURCES+=("$1"); shift ;;
  esac
done

failed=0 linked=0
fail() { printf '  ✗ %s\n' "$1" >&2; failed=1; }

clean_path() { # pasted text -> path: trims spaces and quotes, expands ~, converts C:\... on WSL
  local p=$1
  p="${p#"${p%%[![:space:]]*}"}"
  p="${p%"${p##*[![:space:]]}"}"
  case "$p" in \"*\" | \'*\') p=${p:1:${#p}-2} ;; esac
  case "$p" in
    '~') p=$HOME ;;
    '~/'*) p="$HOME/${p#'~/'}" ;;
    [A-Za-z]:[\\/]*) command -v wslpath >/dev/null 2>&1 && p=$(wslpath -u "$p") ;;
  esac
  printf '%s' "$p"
}

allow_dir() { # add the folder to permissions.additionalDirectories in the personal settings
  local dir=$1 tmp
  if ! command -v jq >/dev/null 2>&1; then
    echo "    jq is missing: add \"$dir\" to permissions.additionalDirectories in .claude/settings.local.json by hand"
    return
  fi
  [ -s "$LOCAL_SETTINGS" ] || echo '{}' >"$LOCAL_SETTINGS"
  tmp="$LOCAL_SETTINGS.tmp.$$"
  if jq --arg d "$dir" '.permissions.additionalDirectories = ((.permissions.additionalDirectories // []) - [$d] + [$d])' \
    "$LOCAL_SETTINGS" >"$tmp" 2>/dev/null; then
    mv "$tmp" "$LOCAL_SETTINGS"
  else
    rm -f "$tmp"
    echo "    .claude/settings.local.json is not valid JSON: add \"$dir\" to permissions.additionalDirectories by hand"
  fi
}

import_one() {
  local src abs name link repos
  src=$(clean_path "$1")
  [ -n "$src" ] || return 0
  if [ ! -d "$src" ]; then
    fail "not a folder: $src"
    return
  fi
  abs=$(cd "$src" && pwd -P)
  case "$ROOT/" in
    "$abs"/*) fail "$abs contains this workspace; pick the folder with your code"; return ;;
  esac
  case "$abs/" in
    "$ROOT"/*) fail "$abs is already inside this workspace"; return ;;
  esac

  name=${NAME:-$(basename "$abs")}
  case "$name" in
    '' | . | .. | .* | */*) fail "bad name '$name': use NAME=<folder name>"; return ;;
  esac
  link="$SERVICES/$name"
  if [ -L "$link" ] && [ "$(cd "$link" 2>/dev/null && pwd -P)" = "$abs" ]; then
    echo "  = services/$name already links to $abs"
    linked=1
  elif [ -e "$link" ] || [ -L "$link" ]; then
    fail "services/$name already exists; link under another name: make import SRC=\"$abs\" NAME=<other>"
    return
  else
    ln -s "$abs" "$link" || { fail "could not create services/$name"; return; }
    echo "  ✓ services/$name -> $abs"
    linked=1
  fi
  allow_dir "$abs"

  # Same depth as repos-context.sh: a .git at most 5 levels below services/.
  repos=$(cd "$abs" && find -L . -mindepth 1 -maxdepth 4 \( "${SKIP[@]}" \) -prune -o -name .git -print -prune 2>/dev/null |
    sed -e 's#/\.git$##' -e 's#^\./##' | sort)
  if [ -z "$repos" ]; then
    echo "    no git repo found within 4 folder levels: Claude will not list it"
    return
  fi
  while IFS= read -r r; do
    [ "$r" = . ] && r="" || r="/$r"
    echo "    repo services/$name$r"
  done <<<"$repos"
}

mkdir -p "$SERVICES"
if [ ${#SOURCES[@]} -gt 0 ]; then
  for s in "${SOURCES[@]}"; do import_one "$s"; done
elif [ -t 0 ]; then
  echo "Link a folder with your code into services/ (no copy). Run \`pwd\` in the folder and paste the path here."
  echo "One path per line, Tab completes, empty line to finish."
  while IFS= read -r -e -p "Path: " line; do
    [ -n "$line" ] || break
    import_one "$line"
  done
else
  echo "No terminal to ask in: make import SRC=/path/to/folder" >&2
  exit 1
fi

if [ "$linked" = 1 ]; then
  echo
  echo "Start a new Claude session (or /clear) so the repo index picks the links up. List: ls -l services/"
fi
exit "$failed"
