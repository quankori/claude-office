#!/usr/bin/env bash
# Runs AI Office: the Go backend (OFFICE_PORT, default 4317) + the Vite dev server (OFFICE_WEB_PORT, default 5173).
# Ctrl+C stops both.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
export OFFICE_HOST=${OFFICE_HOST:-127.0.0.1}
export OFFICE_PORT=${OFFICE_PORT:-4317}
export OFFICE_WEB_PORT=${OFFICE_WEB_PORT:-5173}
export OFFICE_DB=${OFFICE_DB:-$ROOT/data/office.db}

command -v go >/dev/null 2>&1 || { echo "Go >= 1.26 is required (https://go.dev/dl); if it is installed, add /usr/local/go/bin to PATH." >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "Node.js + npm are required." >&2; exit 1; }

if [ ! -f "$ROOT/server/go.sum" ]; then
  (cd "$ROOT/server" && go mod tidy)
fi
if [ ! -d "$ROOT/web/node_modules" ]; then
  if [ -f "$ROOT/web/package-lock.json" ]; then
    (cd "$ROOT/web" && npm ci)
  else
    (cd "$ROOT/web" && npm install)
  fi
fi

trap 'trap - INT TERM EXIT; kill 0 2>/dev/null' INT TERM EXIT

(cd "$ROOT/server" && go run ./cmd/office) &
(cd "$ROOT/web" && npm run dev) &

echo
echo "  AI Office: http://$OFFICE_HOST:$OFFICE_WEB_PORT   (API http://$OFFICE_HOST:$OFFICE_PORT)"
echo "  Demo:      tools/office/scripts/replay.sh"
echo
wait
