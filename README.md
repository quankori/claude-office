# AI Office for Claude Code

A ready-made Claude Code workspace for a team that ships many services. The main session acts as the **Orchestrator**: it hands work to six specialist subagents, keeps an approval gate between analysis and code, and only ships (commit, push, merge requests into `dev` and `stg`, a result comment on the Jira ticket) when tests and review are green. It never merges. Clone it, link your project folder into `services/` with `make import` (or copy it there), put your tokens in `.env`, and it works; no committed file needs editing and there is nothing to run first.

Requirements: a Claude account (Max/Pro, signed in with `claude`, no API key), `git`, `jq`, `curl`; plus `go` (≥ 1.26), `node`, and `uv` for the parts that use them. Jira, Confluence, GitLab and MongoDB are all optional: without Jira you describe the work in words instead of giving a ticket key, and without GitLab shipping stops after the push (see [Without Jira or GitLab](#without-jira-or-gitlab)).

![The AI Office dashboard: each session is a barn, each agent a cow](docs/screenshots/farm-en.png)

| Type a ticket key, or just describe the task | A longer description, no Jira needed | The plan, ready to approve |
|---|---|---|
| ![Ticket box with a task description](docs/screenshots/ticket-box-task-en.png) | ![Task description box](docs/screenshots/task-popover-en.png) | ![Plan of a local task](docs/screenshots/task-plan-en.png) |

The same screens in Vietnamese (the dashboard's default language) are in [`docs/screenshots/`](docs/screenshots/).

## What is inside

| Piece | Where | What it does |
|---|---|---|
| Orchestrator rules | `CLAUDE.md` | role, approval gates, delegation and reporting rules |
| 6 subagents | `.claude/agents/` | ticket-analyst, backend-go, frontend-react, qa-automation, compat-reviewer, db-reader |
| 7 commands | `.claude/commands/` | `/ticket`, `/approve`, `/implement`, `/ship`, `/drop`, `/review`, `/map-services` |
| Templates | `.claude/templates/` | plan, review report, Jira result comment |
| Permissions + hooks | `.claude/settings.json`, `.claude/hooks/` | allow/ask/deny rules, Bash and database guards, git-write gate, formatter, repo discovery, event feed |
| MCP servers | `.mcp.json` + your `.env` | Jira + Confluence, GitLab (writes only through `guard-mcp.sh`), read-only MongoDB |
| Your code | `services/` | link your project folder here with `make import`, or copy it (only `.gitkeep` is committed) |
| Ticket documents | `documents/<KEY>/` | specs, API contracts, notes (`.md`) for one ticket; Claude reads them all (only `.gitkeep` is committed) |
| Helpers | `scripts/` | `import-services.sh` (`make import`: links your code into `services/`), `mcp-run.sh` (gives each MCP server its tokens from `.env`), `db/readonly-user.js` (read-only MongoDB user) |
| AI Office dashboard | `tools/office/` | a 3D low-poly farm (each session a barn, each agent a cow), in Vietnamese or English; type a ticket key or describe a task to plan it, then approve, implement and ship from there; read plans, reviews and the code diff; answer permission prompts |

## Quick start

**1. Install the tools**

| macOS | Linux / WSL |
|---|---|
| `brew install jq go node uv shellcheck` | `sudo apt-get install -y jq shellcheck`, plus [Go ≥ 1.26](https://go.dev/dl), Node.js, [uv](https://docs.astral.sh/uv/) |
| `curl -fsSL https://claude.ai/install.sh \| bash` | same; on WSL install it **inside Linux**, not the Windows build under `/mnt/c/...` (the bash hooks cannot run there) |

Optional: `npm install -g @usebruno/cli` if your repos have Bruno collections.

**2. Set up the workspace**
```bash
git clone <this repo> ai-office && cd ai-office
make import                          # paste the path of your project folder (run `pwd` in it): linked, not copied
cp env.example .env                  # then fill in the tokens IT gave you
```
Prefer a copy? `cp -R ~/work/acme services/` works too (see [Bringing your code](#bringing-your-code)).

**3. Connect Jira, Confluence, GitLab** (each one optional): put the tokens in `.env` (see [Connecting company services](#connecting-company-services)). Leave a service's keys empty to work without it ([Without Jira or GitLab](#without-jira-or-gitlab)).

**4. Start Claude** in the folder (`claude`, or open it in VS Code), accept "trust this folder", then:
1. `/mcp` to check that `atlassian`, `gitlab` (and `db`) show as connected.
2. `/map-services` once, to build `.claude/context/service-map.md`.
3. Optional: put the ticket's documents in `documents/ABC-123/` (any `.md`; `/ticket` also creates the folder).
4. `/ticket ABC-123` to start working, or without Jira `/ticket add a dark mode switch to the settings page`.

**5. Check the machine** (do this on every new machine, especially a Mac):
```bash
bash .claude/hooks/tests/run-guard-tests.sh | tail -1   # must print: Total: 238 PASS, 0 FAIL
make -C tools/office test                               # Go tests + Vitest + build
```

For DB questions (optional), create the read-only MongoDB user once (an admin runs it; on Atlas use the UI: Database Access, role `read`), then set `AI_READONLY_MONGODB_URI` in `.env`:
```bash
AI_PASSWORD='<password>' AI_DATABASES='app,billing' mongosh "<admin-uri>" --file scripts/db/readonly-user.js
```

> **Company laptop:** your IT may push *managed settings* that override this repo (hooks, MCP servers, models): run `/status` in Claude and check *Setting sources*. A corporate proxy goes in `.env` (`HTTPS_PROXY`, `NO_PROXY`). Check which Claude account the company wants you to use with company code.

## Connecting company services

Everything you edit lives in **one file: `.env`** (personal, gitignored, created from [`env.example`](env.example)). The server definitions in [`.mcp.json`](.mcp.json) are committed and contain no secrets. Each server is started through `scripts/mcp-run.sh`, which reads `.env` for that server only: Claude itself never sees the tokens, cannot open `.env`, and a hook blocks commands that reference token variables. This works the same from the terminal, VS Code, or the desktop app. After editing `.env`, run `/mcp` to reconnect.

| Service | MCP server | What to ask IT for | `.env` keys |
|---|---|---|---|
| Jira | `atlassian` ([mcp-atlassian](https://github.com/sooperset/mcp-atlassian), via `uvx`) | Cloud: your email + an [API token](https://id.atlassian.com/manage-profile/security/api-tokens). Server/Data Center: a Personal Access Token | `JIRA_URL`, `JIRA_USERNAME` + `JIRA_API_TOKEN`, or `JIRA_PERSONAL_TOKEN` |
| Confluence | same `atlassian` server | same as Jira | `CONFLUENCE_URL`, `CONFLUENCE_USERNAME` + `CONFLUENCE_API_TOKEN`, or `CONFLUENCE_PERSONAL_TOKEN` |
| GitLab | `gitlab` ([@zereight/mcp-gitlab](https://github.com/zereight/gitlab-mcp), via `npx`) | the API URL (`https://gitlab.<company>/api/v4`) + a personal access token with scope `api` (to open MRs; `read_api` if Claude should only read) | `GITLAB_API_URL`, `GITLAB_PERSONAL_ACCESS_TOKEN` |
| MongoDB | `db` ([mongodb-mcp-server](https://github.com/mongodb-js/mongodb-mcp-server), `--readOnly`, via `npx`) | a URI for the read-only user `ai_readonly` (`?authSource=admin`; add `readPreference=secondaryPreferred` to keep load off the primary) | `AI_READONLY_MONGODB_URI` |
| Bruno | none needed | nothing: collections live in the repos | install `@usebruno/cli`; Claude runs `bru run <folder> --env <local\|dev>` |

Writes are exposed so shipping works (`READ_ONLY_MODE=false`, `GITLAB_PERMISSION_MODE=modify`, which has no delete tools), and `guard-mcp.sh` decides which may run: only what your current message asks for (comment on a ticket, open an MR, re-run a pipeline), or for `/implement` / `/ship` exactly the MRs and one result comment. Never from a subagent; deletes in Jira/Confluence are always blocked; GitLab file and branch writes count as commit + push. Want Claude read-only? Set `READ_ONLY_MODE=true` and `GITLAB_PERMISSION_MODE=readonly` in `.env` (shipping then stops after the push). `bru` is blocked against production environments.

Other knobs (not in `env.example`; add the line to `.env` when you need one): `JIRA_PROJECTS_FILTER` / `CONFLUENCE_SPACES_FILTER` (limit to some projects/spaces), `JIRA_SSL_VERIFY=false` / `CONFLUENCE_SSL_VERIFY=false` (self-signed certificates only), `GITLAB_TOOLSETS` (default `core,pipelines`), `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` (company proxy).

- **Turn a server off** on your machine: add `"disabledMcpjsonServers": ["gitlab"]` to `.claude/settings.local.json`.
- **Use Atlassian OAuth instead of a token** (personal Cloud account): `claude mcp add --transport http --scope local atlassian https://mcp.atlassian.com/v2/mcp`, then `/mcp` → Authenticate. A local-scope server with the same name replaces the project one for you only.
- **Add another server**: add an entry to `.mcp.json` with `"command": "bash"` and `"args": ["${CLAUDE_PROJECT_DIR:-.}/scripts/mcp-run.sh", "--", "<command>", ...]`, put its secrets in `.env`, and add its read-only tool names to `permissions.allow` in `.claude/settings.json`.

## Without Jira or GitLab

Every service is optional. Leave its keys empty in `.env` and the flow skips it. At each session start the `integrations.sh` hook tells Claude which services have keys (it checks only that a key is filled in and never prints a value), so a missing service counts as "not used here", not as an error.

**No Jira: describe the task.** Instead of a key, type what you want, in Claude Code or in the dashboard's ticket box:
```
/ticket Add a dark mode switch to the settings page. Remember the choice per user.
```
This creates a **local task** named after the time, e.g. `TASK-202611021437`, saves your text verbatim in `documents/TASK-202611021437/task.md`, and plans it like a ticket. Add specs or notes to that folder and run `/ticket TASK-202611021437` again to re-plan with them. The rest is the same: `/approve TASK-202611021437`, `/implement TASK-202611021437`, one ticket or task open at a time. A task has no Jira comment: the result report is still written to `.claude/work/<KEY>/jira-comment.md`, and commits read `feat: <summary>` without the key. In the dashboard, anything that is not a key (`ABC-123`) becomes a task; the expand button next to it opens a bigger box for a multi-line description.

**No GitLab: ship stops after the push.** `/ship` (and the end of `/implement`) still commits and pushes the feature branch, then gives a link per target branch to open the merge request by hand (GitLab or GitHub remotes). A repo with no `origin` remote is committed locally only. The ticket still closes. If GitLab has a token but its server did not connect, that is reported as a failure and the ticket stays open for `/ship KEY`.

**No MongoDB:** DATA QUESTIONS in the plan stay open; nothing else changes.

To also hide the "failed" server in `/mcp`, turn it off on your machine in `.claude/settings.local.json`: `{"disabledMcpjsonServers": ["gitlab", "db"]}`.

## Bringing your code

Link your project folder into **`services/`** with `make import`, or copy (or move) it there. Everything in it is gitignored except the placeholder `.gitkeep`.

**Link instead of copy: `make import`.** Your code stays where it is and `services/<name>` becomes a link to it, so there is no second copy to keep in sync:

```bash
cd ~/work/acme && pwd                        # copy the path it prints
cd ~/ai-office && make import                # paste it at "Path:"; one path per line, Tab completes, empty line to finish
make import SRC=~/work/acme                  # the same without the prompt
make import SRC=~/work/acme NAME=acme-v2     # link under another name (default: the folder's name)
```

- You get `services/acme` → `~/work/acme`, and every layout in the table below works through the link. It lists the git repos it found.
- Paths with spaces, quotes, `~` and, on WSL, Windows paths (`C:\work\acme`) are accepted. Running it again for the same folder is harmless; a name already used in `services/` is refused (pick another with `NAME=`).
- It also adds the folder to `permissions.additionalDirectories` in `.claude/settings.local.json`, so Claude edits files there without asking, as it would for any file outside the workspace.
- Claude works in **your own checkout**: the ticket branch and the edits land in `~/work/acme`. Commit or stash your unfinished work there before `/implement`.
- Start a new Claude session (or `/clear`) afterwards. `ls -l services/` lists the links; `unlink services/acme` removes one and never touches your folder (do not `rm -r services/acme/`: with the trailing slash it follows the link into your folder).

Any layout works, with no configuration:

| You copy (or link) | You get |
|---|---|
| `cp -R ~/work/acme services/` (a folder holding many repos) | `services/acme/<repo>`, also grouped: `services/acme/backend/<repo>` (up to 4 folders deep) |
| `cp -R ~/work/order-service ~/work/web-app services/` (single repos) | `services/order-service`, `services/web-app` |
| a monorepo, `cp -R ~/work/platform services/` | one repo `services/platform`; its folders with their own `go.mod` / `package.json` are listed as sub-projects, and a ticket gets one branch in it |

Copy or link the folder **with its `.git`**: Claude creates the ticket branch in each repo and diffs against it. Repos nested inside other repos (submodules, vendored checkouts) and `node_modules`/`vendor`/`dist`/`build` folders are skipped.

**How Claude finds the repos.** At every session start the `repos-context.sh` hook looks for git repos under `services/`, writes `.claude/context/repos.md` (path, stack go / next / react / node / python / java / rust, current and default branch, sub-projects) and hands Claude the list, so the Orchestrator and every subagent use real paths. Linked folders are followed and their repos marked *linked*; since Grep does not follow links when it searches `services/` as a whole, the agents search each repo path from the index. Copied or linked something in mid-session? Start a new session (or `/clear`).

## Agents

Models are aliases (`opus` / `sonnet` / `haiku`), so new model versions are picked up automatically.

| Agent | Model / effort | Permissions | Job |
|---|---|---|---|
| Main session (Orchestrator) | opus | per `settings.json` | coordinates, enforces gates, summarizes |
| `ticket-analyst` | opus / high | plan mode, read-only + Atlassian | ticket → plan (ACs, scope with evidence, options, design, test plan, deploy order, risks) |
| `backend-go` | sonnet / medium | acceptEdits | implements Go; runs gofmt/vet/build/test -race/golangci-lint |
| `frontend-react` | sonnet / medium | acceptEdits | implements the frontend after a Structure map; runs lint/typecheck/test/build |
| `qa-automation` | sonnet / medium | acceptEdits | writes tests from the ACs before code exists; verifies and reports |
| `compat-reviewer` | opus / high | read-only, Bash through an allowlist | backward-compatibility and deploy-safety review |
| `db-reader` | haiku / low | `mcp__db__*` only | the only agent that may read the database |

## Workflow

```
/ticket ABC-123             Jira → ticket.md → ticket-analyst → (DATA QUESTIONS → db-reader → analyst) → plan.md → STOP
     │  you read .claude/work/ABC-123/plan.md
/approve ABC-123 [notes]    apply notes → Status: APPROVED → approval.md (git user.name, time, notes)
     │
/implement ABC-123          check approval → branch feature/ABC-123-<slug> in each affected repo (clean tree required)
                            → QA writes failing tests → backend-go ∥ frontend-react → QA verifies (≤ 3 rounds)
                            → compat-reviewer (BLOCK → fix, ≤ 2 rounds) → summary
                            → QA PASS + review APPROVE: ship (below). Otherwise it stops and tells you why.
ship                        stop if the branch is dev/stg/sbx/prd/main/master → commit (only the ticket's files)
                            → push the feature branch → MR into dev + MR into stg (created, never merged)
                            → comment on the Jira ticket → result table with commit and MR links
```

The Jira comment ([template](.claude/templates/jira-comment.md)) has three parts: (1) the solution in short: files changed, the logic before → after, the impact on production data and other notes; (2) a table of every AC with its tests and PASS/FAIL, with the reason for each failure; (3) the links of the MRs into `dev` and `stg`. Change the target branches in [`.claude/commands/ship.md`](.claude/commands/ship.md).

No Jira? `/ticket <what to do>` creates a local task `TASK-<YYYYMMDDHHMM>` and follows the same steps (see [Without Jira or GitLab](#without-jira-or-gitlab)).

**One ticket at a time.** A ticket is open from `/ticket` until `/ship` has opened its MRs (it writes `.claude/work/<KEY>/done.md`) or you close it with `/drop KEY [reason]` (`dropped.md`; nothing is deleted). While CHAT-123 is open, `/ticket`, `/approve`, `/implement` and `/ship` for CHAT-456 are refused by the `ticket-lock.sh` hook with a message saying which ticket is open, and the Orchestrator refuses plain-language requests for another ticket too.

Other commands:
- `/drop KEY [reason]`: close a ticket without shipping (abandon or park it) so the next one can start; plan, branches and changes stay as they are.
- `/ship KEY`: run the ship step again (after a failure), or ship a ticket whose review is `APPROVE_WITH_CHANGES` once you accept the findings. Type `/implement ABC-1 đừng push` (or "don't push") to skip shipping.
- `/review [KEY | repo...]`: independent review; no argument = every repo with changes.
- `/map-services`: splits the repos into groups of ~5, sweeps them with parallel Explore subagents, and writes an overview table, an HTTP/gRPC/topic dependency graph, and a table → owner/readers map.

Each ticket's files live in `.claude/work/<KEY>/` (gitignored): `ticket.md`, `plan.md`, `data-answers.md`, `approval.md`, `state.md`, `test-plan.md`, `test-report.md`, `review.md`, `summary.md`, `jira-comment.md`, `ship-log.md`. Your own documents for the ticket go in `documents/<KEY>/`: `/ticket` reads every `.md`/`.txt` there (PDFs and images too when relevant), lists them in `ticket.md`, and the analyst, QA and dev agents use them as reference; the plan cites them as `documents/<KEY>/<file>:<line>`.

## Database protection: three layers

| Layer | Where | Stops |
|---|---|---|
| 1. User `ai_readonly` | `scripts/db/readonly-user.js` | built-in role `read` only: no insert/update/delete, no `$out`/`$merge` |
| 2. Read-only MCP | `.mcp.json`: `mongodb-mcp-server --readOnly` | write tools are not registered; pipelines with `$out`/`$merge` are refused; `connect`, `export`, `aggregate-db`, `mongodb-logs`, `list-connections`, the Atlas tools and the MongoDB Assistant tools (which send questions to an external API) are disabled, leaving only the 10 tools `guard-db.sh` allows; server-side JavaScript off; at most 100 documents per query; telemetry off |
| 3. `guard-db.sh` hook | `PreToolUse` on `mcp__db__.*` | only the `db-reader` agent; only `find`, `aggregate`, `count`, `explain` and the metadata tools; blocks `$out`, `$merge`, `$where`, `$function`, `$accumulator` anywhere in the arguments (also inside a pipeline sent as a string) |

On top of that, every other agent has `disallowedTools: mcp__db__*`; `settings.json` denies `psql`/`mysql`/`mongosh`/`redis-cli`; `guard-bash.sh` catches variants (compound commands, `sudo`, `env`, `docker exec … mongosh`, `bash -c '…'`).

## Other safety layers
- **`.claude/settings.json`**: allows test/lint/build for go/npm/pnpm/yarn and read-only git; **asks** for every git write (`commit/push/pull/merge/reset/rebase/revert/cherry-pick/am/tag/stash/restore`), `gh pr`/`gh release`, `docker`, `make`; allows the read-only Jira/Confluence/GitLab tools and `bru run`; **denies** reading `.env*`/`*.pem`/`*.key`, DB CLIs, force pushes, `kubectl apply/delete`, `helm upgrade`, `terraform apply/destroy`. (The template is named `env.example`, without the leading dot, so Claude can still read and maintain it.)
- **Git writes need your request, every time.** `git-intent.sh` (UserPromptSubmit) records which git actions *your current message* asks for: commit, push, push to main, PR, merge, reset… ("đừng commit" / "don't push" / "không merge" do not count). A message that is `/implement` or `/ship` counts as commit + push + MR + one ticket comment, never merge. `guard-bash.sh` blocks every other git write, including ones chained onto other commands (`npm test && git commit -am … && git push`), `--amend`, `--no-verify`, alias tricks, and `gh pr create`. Subagents may only run read-only git. The record is replaced on every message, so nothing carries over, and `settings.json` still asks you to confirm each commit and push (unless you run in bypass mode).
- **Shared branches** `dev`, `stg`, `sbx`, `prd`: `guard-bash.sh` reads the checked-out branch (following `cd` and `git -C`) and the push target, and never lets a commit on them or a push to them through, whatever the message says; pushing all branches at once is blocked too. Change the list with `GUARD_PROTECTED_BRANCHES` in the `env` block of `.claude/settings.json`.
- **`guard-bash.sh`** also blocks DB CLIs, force pushes (`-f`, `--force*`, `+refspec`), `git clean -f`, `rm -r` on `/`, `~`, `*`, or top-level folders, writes through `kubectl/helm/terraform/pulumi`, migrations aimed at prod/staging, reading `.env`/keys, `printenv`/`env`. It splits commands quote-aware and looks inside `bash -c '…'`, `ssh host '…'`, and heredocs fed to a shell, while data heredocs (`python3 - <<EOF`, `git commit -F - <<EOF`) are left alone. Without `jq` it **blocks every Bash command** (fail-closed).
- **Fewer prompts for reading**: when nothing else applies, `guard-bash.sh` allows without a prompt a command that only reads inside the workspace: `cat`, `ls`, `head`/`tail`, `grep` (not recursive), `rg` (not `--hidden`/`--no-ignore`), `find` (no `-exec`/`-delete`), `wc`, `sort`, `diff`, `jq`, `echo`, read-only `git`, `for … do … done` loops over them, `cd`, and `mkdir` inside the workspace. Paths outside the workspace, `~`, `..`, globs over hidden files (`.env*`), redirects other than to `/dev/null`, `$(…)` and background jobs fall back to the normal prompt. Turn it off with `GUARD_AUTO_ALLOW_READONLY=0`.
- **`guard-edit.sh`**: an edit to the guard rails (`CLAUDE.md`, `.claude/settings*.json`, hooks, agents, commands, `.mcp.json`) always asks, even in a mode that accepts edits on its own.
- **`format-on-edit.sh`**: after Edit/Write, runs `goimports`/`gofmt` on `.go` files and the repo's own prettier (`node_modules/.bin`) on frontend files.
- **`office-emit.sh`**: sends every hook event to the AI Office dashboard at `${CLAUDE_OFFICE_URL:-http://127.0.0.1:4317/events}`, with code content removed, command/prompt cut to 200 characters, and MongoDB calls reduced to database and collection. Silent when the dashboard is not running. Disable with `CLAUDE_OFFICE_DISABLED=1`; inspect the payload with `CLAUDE_OFFICE_DRY_RUN=1`.
- **`guard-mcp.sh`**: Jira, Confluence and GitLab writes follow the same rule as git writes (see [Connecting company services](#connecting-company-services)).
- **Approving in the dashboard**: `permission-relay.sh` (PermissionRequest) shows Claude Code's permission prompts in the AI Office dashboard when a dashboard tab is open, with Allow / Deny, and waits up to 60s (`CLAUDE_OFFICE_APPROVE_WAIT`) before the normal prompt appears in the terminal. Deny rules and the guard hooks run before any prompt exists, so the dashboard only replaces the click. Turn it off with `{"env": {"CLAUDE_OFFICE_REMOTE_APPROVE": "0"}}` in `.claude/settings.local.json`. Plans waiting for approval can be read and approved there too (same as `/approve KEY` without notes). Only the dashboard page may do this (the backend listens on 127.0.0.1 and requires a header other sites cannot send), and `guard-bash.sh` stops Claude from calling those endpoints itself.
- **`ticket-lock.sh`**: one ticket at a time (see [Workflow](#workflow)); a new task (`/ticket <description>`) waits for the open ticket too.
- **`integrations.sh`**: at session start, tells Claude which of Jira, Confluence, GitLab and MongoDB have keys in `.env` (names only, never values), so unused services are skipped.
- **Secrets**: commands that reference token variables (`$…_TOKEN`, `$…_PASSWORD`, `$…_MONGODB_URI`…) are blocked; tokens are only for the MCP servers.
- **The guard rails cannot be changed through the shell** (`sed -i`, `cp`, `mv`, `chmod`, `rm` on `CLAUDE.md`, `.claude/settings*.json`, hooks, agents, commands, `.mcp.json`). Hooks are invoked as `bash "<path>"`, so they work even if a checkout loses the executable bit.
- Hook tests: `make hooks-test` (238 cases).

## AI Office dashboard
A 3D low-poly farm showing every agent live (fed by `office-emit.sh`): each session is a barn named after its ticket, each agent a cow that walks to its desk, types, reads, visits the Jira board or the milk tanks (DB), and shows "! Needs you" when it waits for you. The page is in Vietnamese by default (VI / EN switch at the top), shows only the barn of the open ticket (toggle "One barn / All barns"), and has a "Waiting for you" list where you answer permission prompts and approve plans.

Most of a ticket can be run from the page instead of the editor: type the key in the ticket box (runs `/ticket KEY`) or describe the task in words (creates a local task `TASK-<time>`, no Jira needed), then **Approve** (edits the plan like `/approve KEY`), **Approve & implement**, **Ship** or **Drop ticket** (these run the same slash command as Claude Code headless in the workspace; its permission prompts wait in the dashboard). The ticket view renders the plan, review, test report, summary and Jira comment, shows the code the ticket changed as a git-style diff, and keeps Claude's log with a box to answer it. A shipped ticket gets a cattle truck at its barn and a big green banner; a failed run or an API error sets the barn on fire with a red banner and an alarm. Finished barns can be cleared from the list.
```bash
make office                      # backend :4317 + UI with live reload, http://127.0.0.1:5173
make office-serve                # builds the UI once, the backend serves everything: http://127.0.0.1:4317
make office-backend              # the backend alone, no build (serves the last UI build if there is one)
tools/office/scripts/replay.sh   # demo without Claude Code
```
Details: [tools/office/README.md](tools/office/README.md).

## Personal overrides
Put them in `.claude/settings.local.json` (gitignored), for example `{"disabledMcpjsonServers": ["gitlab"]}` to turn a server off on your machine, or `{"env": {"CLAUDE_OFFICE_DISABLED": "1"}}` to stop the dashboard feed (`CLAUDE_OFFICE_URL` points it elsewhere). `make import` adds the folders it links to `permissions.additionalDirectories` there. Tokens go in `.env`.

## Troubleshooting
| Symptom | Fix |
|---|---|
| Every Bash command is blocked with "jq is missing" | install `jq` |
| `make office` says Go is missing although it is installed | add `/usr/local/go/bin` to `PATH` |
| An MCP server shows *Pending approval* | trust the folder when starting `claude`, or `claude mcp reset-project-choices` and start again |
| `/mcp` shows `atlassian` or `gitlab` as failed | fill in the keys in `.env` (the error says which one is empty), check `uv` / `npx` are installed and the proxy settings, then `/mcp` → reconnect. Not using that service? Leave its keys empty and add it to `"disabledMcpjsonServers"` in `.claude/settings.local.json` |
| `/ticket ABC-123` says Jira is not set up | no Jira on this machine: describe the task instead, `/ticket <what to do>` |
| `/mcp` shows `db` as failed | `AI_READONLY_MONGODB_URI` in `.env` is empty or wrong, or `npx` (Node ≥ 20.19) is missing; not using the DB? add `"disabledMcpjsonServers": ["db"]` to `.claude/settings.local.json` |
| Claude does not see a repo | check that it was copied or linked (`make import` lists the repos it finds) with its `.git` folder and sits at most 4 folders deep in `services/`, then start a new session and look at `.claude/context/repos.md` |
| Claude asks for permission to edit files in a linked repo | the link was made by hand: run `make import SRC=<the folder>` once, which adds it to `additionalDirectories` in `.claude/settings.local.json` |
| Shipping created no MR for a repo | GitLab is not set up (the report has links to open the MRs by hand), the remote has no `dev`/`stg` branch, or `origin` is not on GitLab; see `.claude/work/<KEY>/ship-log.md` |
| The Jira comment was not posted | `READ_ONLY_MODE=true` in `.env`, or the Atlassian server is down; the text is in `.claude/work/<KEY>/jira-comment.md` |
| `/ticket` says another ticket is still open | finish it (`/implement` ends with `/ship`, which closes it) or close it with `/drop KEY` |
| A permission prompt takes up to a minute to appear in the terminal | a dashboard tab is open and waits for your answer there; answer it there, close the tab, or set `CLAUDE_OFFICE_REMOTE_APPROVE=0` |
| A hook blocks something legitimate | read the reason on stderr; add a case to `.claude/hooks/tests/run-guard-tests.sh`, then adjust the hook |

## TODO

Gaps found when checking whether someone outside the team can clone this and use it with a Go + React stack, mostly from one web page. Highest impact first.

**Shipping outside the Jira + GitLab + `dev`/`stg` flow**
- [ ] Configurable MR targets: `/ship` always targets `dev` and `stg` (`.claude/commands/ship.md`), so a repo with only `main` gets no MR at all. Read the targets from `.env` (e.g. `SHIP_TARGETS=dev,stg`), defaulting to the repo's default branch; keep `git-intent.sh` / `guard-bash.sh` protected branches in step.
- [ ] GitHub pull requests: with a GitHub remote `/ship` only prints a compare link. Open the PR with `gh pr create` when the remote is GitHub (allowed only under `/implement` / `/ship`, like GitLab MRs), with tests in `run-guard-tests.sh`.
- [ ] GitHub Issues as a ticket source next to Jira and local tasks (`/ticket #123`), and a result comment on the issue.

**Using it from one web page**
- [ ] `make start`: one command that checks the machine, builds the UI and serves everything on one port (today `make office-serve`), then opens the browser. Put it first in Quick start instead of `make office` (two ports, dev mode).
- [ ] `make doctor`: check `jq` (without it every Bash command is blocked), `go`, `node`, `uv`, that `claude` is installed inside Linux/macOS and signed in, that `.env` exists and which services have keys. Show the same checks on the dashboard.
- [ ] Run `/map-services` and `/review` from the page: the runner accepts only `ticket`, `approve`, `implement`, `ship`, `drop` (`tools/office/server/internal/runner/runner.go`).
- [ ] Add ticket documents from the page (upload into `documents/<KEY>/`) instead of the file system.
- [ ] Dashboard language from the browser (`navigator.language`) instead of Vietnamese by default (`tools/office/web/src/farm/view.ts`).

**Open-source housekeeping**
- [ ] CI in `.github/workflows`: `make hooks-test` and `make office-test` on Ubuntu and macOS (the hooks must keep working with bash 3.2).
- [ ] Replace `git clone <this repo>` with the real URL; consider renaming the repo to match "AI Office".
- [ ] Say in README that only Go and React/Next.js have implementer agents: Python/Java/Rust repos are indexed but nobody writes code for them.
- [ ] Model choice: `.claude/settings.json` pins `"model": "opus"`; with several subagents per ticket a Pro plan hits its limit fast. Document overriding it in `.claude/settings.local.json`, or default to a cheaper model for subagents.
- [ ] `CONTRIBUTING.md` (how to run the tests, how to add a guard case) and `SECURITY.md`.

## License

[MIT](LICENSE). Jira, Confluence, GitLab and MongoDB are reached through third-party MCP servers (`mcp-atlassian`, `@zereight/mcp-gitlab`, `mongodb-mcp-server`) that `uvx` / `npx` download at run time under their own licenses; Claude Code needs your own Claude account.
