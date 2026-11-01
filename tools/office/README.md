# AI Office: a low-poly 3D farm where cows do your Claude Code work

The hook `.claude/hooks/office-emit.sh` sends every Claude Code event to a Go backend. The UI draws a 3D low-poly farm: every Claude Code session is a red barn, every agent is a cow. The Lead cow (straw hat, gold bell) and the subagent cows (a scarf in their role's color) walk in from the barn door, sit on hay bales and type on laptops, read, stand at the Jira board or the milk tanks (the DB), munch hay on a break, and raise a "!" when they need you. Around the barns: fields, a windmill, a silo, a pond, chickens, and a day/night cycle.

The page around the scene (Vietnamese by default; VI / EN switch at the top, remembered by the browser):
- **Left, Barns**: every session with its status (working / needs you / resting), what the Lead is doing, and its helper cows. Click one to fly the camera to its barn.
- **Right, Activity**: first **Waiting for you**: Claude Code permission prompts with Allow / Deny (relayed by `.claude/hooks/permission-relay.sh`; with no answer within 60s the prompt appears in the terminal instead) and plans waiting for approval with "Read the plan" / "Approve" (same as `/approve KEY` without notes: the Status lines become APPROVED and `approval.md` records the git user). Then counters (reads, edits, commands, times it asked you), the selected cow's card and history, and a live feed you can filter for the whole farm or one barn.
- **Toolbar**: whole farm, focus the selected barn, labels on/off, **one barn / all barns** (default: only the barn of the session on the open ticket; the others stay in the list, dimmed), zoom, full screen, PNG screenshot, day/night.

Mouse: drag to pan, right-drag to rotate, wheel to zoom; click a cow to select it, click a barn (or its name tag) to focus it.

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
                                   state.Office (in memory) ──SSE /stream──► web/ (React + Three.js/R3F + Zustand)
                                   store (SQLite, modernc) ◄── GET /history, /sessions (TanStack Query)
```

- **API**: `POST /events` (≤ 64KB, returns 204), `GET /state` (snapshot with `bootId`, `seq` and pending `permissions`), `GET /stream` (SSE: `hello`, `event`, `purge`, `permissions`, `plans`, `ping` every 15s), `GET /history?session=&agent=&before=&limit=`, `GET /sessions`, `GET /healthz` (with the number of open dashboard tabs).
- **Approvals**: the relay hook calls `POST /permissions?wait=<s>` (the PermissionRequest input) and long-polls `GET /permissions/{id}/wait` → `allow` / `deny` / `timeout`; the page answers with `POST /permissions/{id}/decide`. Plans: `GET /plan?cwd=&key=` returns the text, `POST /plan/approve` approves it. The two user actions require the `X-AI-Office: 1` header (a page on another site cannot send it without a CORS preflight, which is never granted) and a loopback or allowed Origin; plans can only be read or approved in a folder a session works in.
- **Restarts**: the backend rebuilds its state from the last hour of events in SQLite; the UI notices a new `bootId` or a reopened SSE stream, calls `/state`, then applies only deltas with a higher `seq`.
- **Safety**: listens on `127.0.0.1` only; a POST with a foreign `Origin` header is rejected (so other websites cannot inject fake events); it only reads `<cwd>/.claude/work/<KEY>/` (the plan's status line, `done.md` / `dropped.md`, and the plan text when you open it), and it only writes there when you press Approve (`plan.md` status lines, `approval.md`).

## Event → farm mapping

| Event | State | What the cow does |
|---|---|---|
| `SessionStart` | | a new barn appears on the farm (up to 12; the oldest go first) |
| `SubagentStart` | arriving | walks from the barn door to its role's desk (A* on the floor plan) |
| Read / Grep / Glob / WebFetch | reading | sits and reads; the laptop shows a page, the file name floats above |
| Edit / Write | typing | sits and types with both hooves; the file name floats above |
| Bash | terminal | types faster on a green terminal |
| `mcp__atlassian__*` | jira | stands at the Jira board, pointing |
| `mcp__db__*` | db | stands at the milk tanks; their lights blink |
| Agent / Task | delegating | raises a hoof |
| `PermissionRequest`, `Notification` (permission/idle) | waiting | a red "! Needs you" tag, a sound, a browser notification |
| `SubagentStop`, `Stop` | break | walks to the hay bar and munches |
| silent for `OFFICE_STALE_AFTER` | | dozes ("zzz") |
| `/ticket KEY`, `/implement KEY`, ... | | the ticket key floats above the Lead and on the barn's name tag |
| writing `.claude/work/KEY/plan.md` | | papers and a red flag on the "Awaiting approval" hay bale until `/approve KEY` |

Duplicate roles and other agent types (Explore, general-purpose, ...) sit at the picnic table. Every animation is held for at least 0.7s so it does not flicker. Click "Alerts" once (browsers require a user gesture) to get notifications.

Everything is modeled in code (`web/src/farm/`: `Cow.tsx`, `Barn.tsx`, `Farm.tsx`); there are no external assets. Static scenery is merged per material after mount (`Bake` in `kit.tsx`) to keep the draw calls low; the floor plan, seat assignment and path finding are the tested pure functions in `web/src/office/`.
