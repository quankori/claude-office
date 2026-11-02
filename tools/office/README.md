# AI Office: a low-poly 3D farm where cows do your Claude Code work

The hook `.claude/hooks/office-emit.sh` sends every Claude Code event to a Go backend. The UI draws a 3D low-poly farm: every Claude Code session is a red barn, every agent is a cow. The Lead cow (straw hat, gold bell) and the subagent cows (a scarf in their role's color) walk in from the barn door, sit on hay bales and type on laptops, read, stand at the Jira board or the milk tanks (the DB), munch hay on a break, and raise a "!" when they need you. Around the barns: fields, a windmill, a silo, a pond, chickens, and a day/night cycle.

The page around the scene (Vietnamese by default; VI / EN switch at the top, remembered by the browser):
- **Top, ticket box**: type a key (`ABC-123`) and press "Plan it" to run `/ticket ABC-123`. Without Jira, type what to do instead ("Add a dark mode switch to settings"; the expand button opens a bigger box): the backend picks the key `TASK-<YYYYMMDDHHMM>`, writes the text to `<workspace>/documents/<KEY>/task.md`, and runs `/ticket <KEY>`. While a ticket is open the box shows its status and next steps: **Approve** (edits the plan like `/approve KEY` without notes), **Approve & implement**, **Implement & ship**, **Ship**, **Plan again**, **Drop ticket**. Every step but Approve starts Claude Code headless in the workspace with that exact slash command (see [Runs](#runs-from-the-dashboard)); steps that commit, push or open MRs ask "sure?" first. While a run works, the box shows it with a timer, the number of permission prompts waiting, and Stop. "Tickets" lists every ticket folder.
- **Ticket view** (click the key, a banner, or a ticket in the list): tabs for the ticket, the plan (rendered Markdown: tables, lists, code; approve with notes from here), **code changes** (per repo of `state.md`: changed files with +/− counts and a git-style diff with old/new line numbers, uncommitted and new files included while the ticket branch is checked out), tests, review, result (summary, ship log, Jira comment), the **Claude log** of the runs (what it said, the tools it used, its final answer, its permission prompts, and a box to answer it), and **Tokens**: what the ticket cost in tokens (fresh input, output, cache write, cache read, model calls), per agent and model. The ticket box and the ticket list show the total too.
- **Left, Barns**: every session, named after its ticket, with its status (working / needs you / resting / on fire / shipped), what the Lead is doing, and its helper cows. Click one to fly the camera to its barn; × clears a barn (Stop for a run in progress); "Clear N finished" removes the barns that ended, went quiet, or whose ticket is shipped or dropped (they stay cleared after a restart).
- **Big signals**, readable from across the room: a shipped ticket parks a cattle truck at its barn with a green "SHIPPED" sign and banner (fanfare); a failed run or an API error (`StopFailure` hook) sets the barn on fire with flames, smoke, a red "BARN ON FIRE" sign and banner (alarm); a plan ready to read gets an amber banner. The stage edge glows in the same color, the tab title shows the state, and the barn comes into view even in one barn mode. The fire goes out when the ticket ships, or when a new run of it starts.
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
| `make office-backend` | the backend alone on `:4317`, no build: serves the last UI build (`web/dist`) if there is one, otherwise only the API (for the hooks' event feed, or a UI started with `npm run dev`) |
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
| `OFFICE_WORKSPACE` | the folder above with `.claude/commands/ticket.md` | where runs start and whose `.claude/work/` tickets the page shows |
| `OFFICE_CLAUDE_BIN` | found automatically | Claude Code executable for runs; otherwise `~/.local/bin/claude`, `~/.claude/local/claude`, `claude` on PATH (not a Windows one under `/mnt/`), then the newest binary of the VS Code / Cursor extension |
| `OFFICE_RUNS` | `1` | `0`: the page cannot start Claude Code (the ticket box shows why) |
| `OFFICE_RUN_PERMISSION_MODE` | `acceptEdits` | runs edit files in the workspace without asking (`guard-edit.sh` still asks for the guard rails); `default`: every edit asks |

## Architecture

```
office-emit.sh ──POST /events──► server/ (Go, net/http)
                                   event.Normalize → {agentKey, role, state, tool, target, ticketKey, ts}
                                   state.Office (in memory) ──SSE /stream──► web/ (React + Three.js/R3F + Zustand)
                                   store (SQLite, modernc) ◄── GET /history, /sessions (TanStack Query)
```

- **API**: `POST /events` (≤ 64KB, returns 204), `GET /state` (snapshot with `bootId`, `seq` and pending `permissions`), `GET /stream` (SSE: `hello`, `event`, `purge`, `permissions`, `plans`, `ping` every 15s), `GET /history?session=&agent=&before=&limit=`, `GET /sessions`, `GET /healthz` (with the number of open dashboard tabs and the runner). Tickets: `GET /tickets` (folders of `<workspace>/.claude/work/`, the open one first), `GET /tickets/{key}/docs/{name}` (`plan`, `review`, `test-report`, … only), `GET /tickets/{key}/usage` (tokens per agent and model, counted from the workspace's Claude Code transcripts in `~/.claude/projects/<workspace>/`: a session's messages count for the ticket of the last `/ticket`, `/approve`, `/implement`, `/ship` or `/drop KEY` typed in it, until 15 minutes after the ticket closes; a subagent counts for the ticket of the Agent call that started it; `CLAUDE_CONFIG_DIR` moves the folder), `GET /tickets/{key}/diff` (per repo of `state.md`: `git diff <base SHA>`, read-only, with repo config unable to run programs: no external diff, textconv or fsmonitor). Runs: `GET /runs/{id}/log`; SSE adds `run`, `runs` and `runlog`.
- **Approvals**: the relay hook calls `POST /permissions?wait=<s>` (the PermissionRequest input) and long-polls `GET /permissions/{id}/wait` → `allow` / `deny` / `timeout`; the page answers with `POST /permissions/{id}/decide`. Plans: `GET /plan?cwd=&key=` returns the text, `POST /plan/approve` approves it. The two user actions require the `X-AI-Office: 1` header (a page on another site cannot send it without a CORS preflight, which is never granted) and a loopback or allowed Origin; plans can only be read or approved in a folder a session works in (or the workspace). The other user actions take the same header: `POST /actions/runs` (start `/<command> <KEY> [notes]`), `POST /actions/runs/{id}/reply`, `POST /actions/runs/{id}/stop`, `POST /actions/dismiss` (clear barns).

### Runs from the dashboard
A run is Claude Code started by the backend in the workspace: `claude -p --input-format stream-json --output-format stream-json --permission-prompt-tool stdio --permission-mode acceptEdits --session-id <uuid>` with one user message, the slash command (`/ticket`, `/approve` with notes, `/implement`, `/ship`, `/drop`; nothing else is accepted). `POST /actions/runs` takes `{command, ticketKey, notes}`, or `{command: "ticket", task}` for a local task (8 to 8000 characters; 409 while a ticket is open; the task folder is removed again if the run cannot start). It is the user's own message, so the hooks treat it as typed in Claude Code: `ticket-lock.sh` keeps one ticket at a time, `git-intent.sh` grants commit/push/MR only for `/implement` and `/ship`, and the guards run on every tool call. Its permission prompts are relayed to the "Waiting for you" list (the relay hook is off for runs, `CLAUDE_OFFICE_REMOTE_APPROVE=0`) and wait up to 30 minutes, since there is no terminal to fall back to; no answer means deny. One run at a time; one process per turn: a reply resumes the same session (`--resume`). Stop kills the run's process group. Runs live in memory and stop with the backend. The log keeps Claude's text, its tool calls (one line each) and its final answer, not the tool output.
- **Restarts**: the backend rebuilds its state from the last hour of events in SQLite; the UI notices a new `bootId` or a reopened SSE stream, calls `/state`, then applies only deltas with a higher `seq`.
- **Safety**: listens on `127.0.0.1` only; a POST with a foreign `Origin` header is rejected (so other websites cannot inject fake events); it only reads `<cwd>/.claude/work/<KEY>/` (the plan's status line, `done.md` / `dropped.md`, the documents when you open them) and, for the code view, runs read-only `git` in the repos a ticket's `state.md` lists inside the workspace; it only writes there when you press Approve (`plan.md` status lines, `approval.md`). Clearing a barn writes only to its own SQLite. Starting Claude Code is the one thing it does beyond that, and only when you press a button.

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
| writing `.claude/work/KEY/done.md` (`/ship`) | | a cattle truck parks at the barn, a big "SHIPPED" sign and a green banner |
| `StopFailure` (API error), a run that fails | | the barn burns: flames, smoke, a red "BARN ON FIRE" sign and banner, an alarm |

Duplicate roles and other agent types (Explore, general-purpose, ...) sit at the picnic table. Every animation is held for at least 0.7s so it does not flicker. Click "Alerts" once (browsers require a user gesture) to get notifications.

Everything is modeled in code (`web/src/farm/`: `Cow.tsx`, `Barn.tsx`, `Farm.tsx`); there are no external assets. Static scenery is merged per material after mount (`Bake` in `kit.tsx`) to keep the draw calls low; the floor plan, seat assignment and path finding are the tested pure functions in `web/src/office/`.
