# AI Office: a pixel-art office that shows your Claude Code agents at work

The hook `.claude/hooks/office-emit.sh` sends every Claude Code event to a Go backend. The UI draws a 2D office: the Lead (the main session) and six subagents walk to their desks, read documents, type, run terminals, stand at the Jira board or the DB rack, and raise a "!" when they need you.

## Run

```bash
make office                      # from the repo root or tools/office; open http://127.0.0.1:5173
tools/office/scripts/replay.sh   # (another terminal) replay a demo: 2 sessions, 6 agents
```

Requires Go ≥ 1.26 (because of `modernc.org/sqlite`), Node.js ≥ 20, bash, curl. The first `make office` runs `go mod tidy` and `npm install` for you.

| Command | What it does |
|---|---|
| `make office` | backend on `:4317` + Vite dev on `:5173` (proxies the API); Ctrl+C stops both |
| `make office-serve` | builds the UI, then the backend serves everything on `:4317` (single port) |
| `make test` | `go vet` + `go test ./...` + `npm test` + `npm run build` |
| `make replay` / `scripts/replay.sh --speed 2 --sessions 1` | demo without Claude Code |

Environment variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `OFFICE_HOST` | `127.0.0.1` | listen on the local machine only |
| `OFFICE_PORT` | `4317` | API; matches the hook's default `CLAUDE_OFFICE_URL` |
| `OFFICE_WEB_PORT` | `5173` | Vite dev server |
| `OFFICE_DB` | `tools/office/data/office.db` | SQLite history (gitignored) |
| `OFFICE_STALE_AFTER` | `10m` | agents silent for longer fade out |
| `OFFICE_PURGE_AFTER` | `1h` | agents silent for longer leave the office |
| `OFFICE_RETENTION_DAYS` | `7` | how many days of history to keep |
| `OFFICE_ALLOWED_ORIGINS` | | extra Origins allowed to POST /events (comma-separated) |

## Architecture

```
office-emit.sh ──POST /events──► server/ (Go, net/http)
                                   event.Normalize → {agentKey, role, state, tool, target, ticketKey, ts}
                                   state.Office (in memory) ──SSE /stream──► web/ (React + PixiJS + Zustand)
                                   store (SQLite, modernc) ◄── GET /history, /sessions (TanStack Query)
```

- **API**: `POST /events` (≤ 64KB, returns 204), `GET /state` (snapshot with `bootId` and `seq`), `GET /stream` (SSE: `hello`, `event`, `purge`, `ping` every 15s), `GET /history?session=&agent=&before=&limit=`, `GET /sessions`, `GET /healthz`.
- **Restarts**: the backend rebuilds its state from the last hour of events in SQLite; the UI notices a new `bootId` or a reopened SSE stream, calls `/state`, then applies only deltas with a higher `seq`.
- **Safety**: listens on `127.0.0.1` only; a POST with a foreign `Origin` header is rejected (so other websites cannot inject fake events); the only file it reads is `<cwd>/.claude/work/<KEY>/plan.md` (first 4KB) to tell whether a plan awaits approval.

## Event → office mapping

| Event | State | Animation |
|---|---|---|
| `SubagentStart` | arriving | walks from the door to its role's desk (A*) |
| Read / Grep / Glob / WebFetch | reading | holds a document; the monitor shows a page |
| Edit / Write | typing | types; the monitor scrolls code |
| Bash | terminal | types; the monitor shows a green terminal |
| `mcp__atlassian__*` | jira | stands pointing at the Jira board |
| `mcp__db__*` | db | stands at the server rack; LEDs blink faster |
| Agent / Task | delegating | the Lead raises a hand with a "…" bubble |
| `PermissionRequest`, `Notification` (permission/idle) | waiting | blinking "!" bubble, a sound, a "Needs you" notification |
| `SubagentStop`, `Stop` | break | walks to the coffee corner with a mug |
| `/ticket KEY`, `/implement KEY`, ... | | the ticket key floats above the Lead |
| writing `.claude/work/KEY/plan.md` | | a document lies on the "Awaiting approval" desk until `/approve KEY` |

Duplicate roles and other agent types (Explore, general-purpose, ...) use the hot desk. Every animation is held for at least 0.7s so it does not flicker. Click "Enable alerts & sound" once (browsers require a user gesture) to get notifications.

Every sprite is drawn in code in `web/src/office/sprites.ts`; there are no external assets.
