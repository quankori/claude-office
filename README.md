# AI Office for Claude Code

A ready-made Claude Code workspace for a team that ships many services. The main session acts as the **Orchestrator**: it hands work to six specialist subagents, keeps an approval gate between analysis and code, and only ships (commit, push, merge requests into `dev` and `stg`, a result comment on the Jira ticket) when tests and review are green. It never merges. Clone it, copy your project folder into `services/`, put your tokens in `.env`, and it works; no committed file needs editing and there is nothing to run first.

Requirements: a Claude account (Max/Pro, signed in with `claude`, no API key), `git`, `jq`, `curl`; plus `go` (≥ 1.26), `node`, and `uv` for the parts that use them.

## What is inside

| Piece | Where | What it does |
|---|---|---|
| Orchestrator rules | `CLAUDE.md` | role, approval gates, delegation and reporting rules |
| 6 subagents | `.claude/agents/` | ticket-analyst, backend-go, frontend-react, qa-automation, compat-reviewer, db-reader |
| 7 commands | `.claude/commands/` | `/ticket`, `/approve`, `/implement`, `/ship`, `/drop`, `/review`, `/map-services` |
| Templates | `.claude/templates/` | plan, review report, Jira result comment |
| Permissions + hooks | `.claude/settings.json`, `.claude/hooks/` | allow/ask/deny rules, Bash and SQL guards, git-write gate, formatter, repo discovery, event feed |
| MCP servers | `.mcp.json` + your `.env` | Jira + Confluence, GitLab (writes only through `guard-mcp.sh`), read-only Postgres |
| Your code | `services/` | copy your project folder here (only `.gitkeep` is committed) |
| Ticket documents | `documents/<KEY>/` | specs, API contracts, notes (`.md`) for one ticket; Claude reads them all (only `.gitkeep` is committed) |
| Two helpers | `scripts/` | `mcp-run.sh` (gives each MCP server its tokens from `.env`), `db/readonly-role.sql` (read-only DB role) |
| AI Office dashboard | `tools/office/` | a 3D low-poly farm (each session a barn, each agent a cow), in Vietnamese or English; answer permission prompts and approve plans there |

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
cp -R ~/work/acme services/          # your project folder (or just the repos) goes into services/
cp env.example .env                  # then fill in the tokens IT gave you
```

**3. Connect Jira, Confluence, GitLab**: put the tokens in `.env` (see [Connecting company services](#connecting-company-services)).

**4. Start Claude** in the folder (`claude`, or open it in VS Code), accept "trust this folder", then:
1. `/mcp` to check that `atlassian`, `gitlab` (and `db`) show as connected.
2. `/map-services` once, to build `.claude/context/service-map.md`.
3. Optional: put the ticket's documents in `documents/ABC-123/` (any `.md`; `/ticket` also creates the folder).
4. `/ticket ABC-123` to start working.

**5. Check the machine** (do this on every new machine, especially a Mac):
```bash
bash .claude/hooks/tests/run-guard-tests.sh | tail -1   # must print: Total: 190 PASS, 0 FAIL
make -C tools/office test                               # Go tests + Vitest + build
```

For DB questions, also set `AI_READONLY_DATABASE_URI` in `.env` and create the read-only role:
```bash
psql "<admin-uri>" -v ai_password='<password>' -f scripts/db/readonly-role.sql
```

> **Company laptop:** your IT may push *managed settings* that override this repo (hooks, MCP servers, models): run `/status` in Claude and check *Setting sources*. A corporate proxy goes in `.env` (`HTTPS_PROXY`, `NO_PROXY`). Check which Claude account the company wants you to use with company code.

## Connecting company services

Everything you edit lives in **one file: `.env`** (personal, gitignored, created from [`env.example`](env.example)). The server definitions in [`.mcp.json`](.mcp.json) are committed and contain no secrets. Each server is started through `scripts/mcp-run.sh`, which reads `.env` for that server only: Claude itself never sees the tokens, cannot open `.env`, and a hook blocks commands that reference token variables. This works the same from the terminal, VS Code, or the desktop app. After editing `.env`, run `/mcp` to reconnect.

| Service | MCP server | What to ask IT for | `.env` keys |
|---|---|---|---|
| Jira | `atlassian` ([mcp-atlassian](https://github.com/sooperset/mcp-atlassian), via `uvx`) | Cloud: your email + an [API token](https://id.atlassian.com/manage-profile/security/api-tokens). Server/Data Center: a Personal Access Token | `JIRA_URL`, `JIRA_USERNAME` + `JIRA_API_TOKEN`, or `JIRA_PERSONAL_TOKEN` |
| Confluence | same `atlassian` server | same as Jira | `CONFLUENCE_URL`, `CONFLUENCE_USERNAME` + `CONFLUENCE_API_TOKEN`, or `CONFLUENCE_PERSONAL_TOKEN` |
| GitLab | `gitlab` ([@zereight/mcp-gitlab](https://github.com/zereight/gitlab-mcp), via `npx`) | the API URL (`https://gitlab.<company>/api/v4`) + a personal access token with scope `api` (to open MRs; `read_api` if Claude should only read) | `GITLAB_API_URL`, `GITLAB_PERSONAL_ACCESS_TOKEN` |
| Postgres | `db` (postgres-mcp, restricted) | a URI for the read-only role | `AI_READONLY_DATABASE_URI` |
| Bruno | none needed | nothing: collections live in the repos | install `@usebruno/cli`; Claude runs `bru run <folder> --env <local\|dev>` |

Writes are exposed so shipping works (`READ_ONLY_MODE=false`, `GITLAB_PERMISSION_MODE=modify`, which has no delete tools), and `guard-mcp.sh` decides which may run: only what your current message asks for (comment on a ticket, open an MR, re-run a pipeline), or for `/implement` / `/ship` exactly the MRs and one result comment. Never from a subagent; deletes in Jira/Confluence are always blocked; GitLab file and branch writes count as commit + push. Want Claude read-only? Set `READ_ONLY_MODE=true` and `GITLAB_PERMISSION_MODE=readonly` in `.env` (shipping then stops after the push). `bru` is blocked against production environments.

Other knobs: `JIRA_PROJECTS_FILTER` / `CONFLUENCE_SPACES_FILTER` (limit to some projects/spaces), `JIRA_SSL_VERIFY=false` (self-signed certificates only), `GITLAB_TOOLSETS` (default `core,pipelines`).

- **Turn a server off** on your machine: add `"disabledMcpjsonServers": ["gitlab"]` to `.claude/settings.local.json`.
- **Use Atlassian OAuth instead of a token** (personal Cloud account): `claude mcp add --transport http --scope local atlassian https://mcp.atlassian.com/v2/mcp`, then `/mcp` → Authenticate. A local-scope server with the same name replaces the project one for you only.
- **Add another server**: add an entry to `.mcp.json` with `"command": "bash"` and `"args": ["${CLAUDE_PROJECT_DIR:-.}/scripts/mcp-run.sh", "--", "<command>", ...]`, put its secrets in `.env`, and add its read-only tool names to `permissions.allow` in `.claude/settings.json`.

## Bringing your code

Copy (or move) your project folder into **`services/`**. Everything in it is gitignored except the placeholder `.gitkeep`. Any layout works, with no configuration:

| You copy | You get |
|---|---|
| `cp -R ~/work/acme services/` (a folder holding many repos) | `services/acme/<repo>`, also grouped: `services/acme/backend/<repo>` (up to 4 folders deep) |
| `cp -R ~/work/order-service ~/work/web-app services/` (single repos) | `services/order-service`, `services/web-app` |
| a monorepo, `cp -R ~/work/platform services/` | one repo `services/platform`; its folders with their own `go.mod` / `package.json` are listed as sub-projects, and a ticket gets one branch in it |

Copy the folder **with its `.git`**: Claude creates the ticket branch in each repo and diffs against it. Repos nested inside other repos (submodules, vendored checkouts) and `node_modules`/`vendor`/`dist`/`build` folders are skipped.

**How Claude finds the repos.** At every session start the `repos-context.sh` hook looks for git repos under `services/`, writes `.claude/context/repos.md` (path, stack go / next / react / node / python / java / rust, current and default branch, sub-projects) and hands Claude the list, so the Orchestrator and every subagent use real paths. Copied something in mid-session? Start a new session (or `/clear`).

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
| 1. Role `ai_readonly` | `scripts/db/readonly-role.sql` | SELECT-only grants; `default_transaction_read_only = on`; `statement_timeout = 30s`; at most 5 connections |
| 2. Restricted MCP | `.mcp.json`: `uvx postgres-mcp --access-mode=restricted` | the server runs read-only transactions with execution time limits |
| 3. `guard-sql.sh` hook | `PreToolUse` on `mcp__db__.*` | only the `db-reader` agent; strips comments/strings, then allows exactly **one** SELECT/WITH/EXPLAIN/SHOW; blocks write/DDL keywords (also inside CTEs), `SELECT INTO`, `FOR UPDATE/SHARE`, side-effect functions (`pg_terminate_backend`, `dblink`, `nextval`, `pg_sleep`, `lo_*`…) |

On top of that, every other agent has `disallowedTools: mcp__db__*`; `settings.json` denies `psql`/`mysql`/`mongosh`/`redis-cli`; `guard-bash.sh` catches variants (compound commands, `sudo`, `env`, `docker exec … psql`, `bash -c '…'`).

## Other safety layers
- **`.claude/settings.json`**: allows test/lint/build for go/npm/pnpm/yarn and read-only git; **asks** for every git write (`commit/push/pull/merge/reset/rebase/revert/cherry-pick/am/tag/stash/restore`), `gh pr`/`gh release`, `docker`, `make`; allows the read-only Jira/Confluence/GitLab tools and `bru run`; **denies** reading `.env*`/`*.pem`/`*.key`, DB CLIs, force pushes, `kubectl apply/delete`, `helm upgrade`, `terraform apply/destroy`. (The template is named `env.example`, without the leading dot, so Claude can still read and maintain it.)
- **Git writes need your request, every time.** `git-intent.sh` (UserPromptSubmit) records which git actions *your current message* asks for: commit, push, push to main, PR, merge, reset… ("đừng commit" / "don't push" / "không merge" do not count). A message that is `/implement` or `/ship` counts as commit + push + MR + one ticket comment, never merge. `guard-bash.sh` blocks every other git write, including ones chained onto other commands (`npm test && git commit -am … && git push`), `--amend`, `--no-verify`, alias tricks, and `gh pr create`. Subagents may only run read-only git. The record is replaced on every message, so nothing carries over, and `settings.json` still asks you to confirm each commit and push (unless you run in bypass mode).
- **Shared branches** `dev`, `stg`, `sbx`, `prd`: `guard-bash.sh` reads the checked-out branch (following `cd` and `git -C`) and the push target, and never lets a commit on them or a push to them through, whatever the message says; pushing all branches at once is blocked too. Change the list with `GUARD_PROTECTED_BRANCHES` in the `env` block of `.claude/settings.json`.
- **`guard-bash.sh`** also blocks DB CLIs, force pushes (`-f`, `--force*`, `+refspec`), `git clean -f`, `rm -r` on `/`, `~`, `*`, or top-level folders, writes through `kubectl/helm/terraform/pulumi`, migrations aimed at prod/staging, reading `.env`/keys, `printenv`/`env`. It splits commands quote-aware and looks inside `bash -c '…'`, `ssh host '…'`, and heredocs fed to a shell, while data heredocs (`python3 - <<EOF`, `git commit -F - <<EOF`) are left alone. Without `jq` it **blocks every Bash command** (fail-closed).
- **`format-on-edit.sh`**: after Edit/Write, runs `goimports`/`gofmt` on `.go` files and the repo's own prettier (`node_modules/.bin`) on frontend files.
- **`office-emit.sh`**: sends every hook event to the AI Office dashboard at `${CLAUDE_OFFICE_URL:-http://127.0.0.1:4317/events}`, with code content removed and command/SQL/prompt cut to 200 characters. Silent when the dashboard is not running. Disable with `CLAUDE_OFFICE_DISABLED=1`; inspect the payload with `CLAUDE_OFFICE_DRY_RUN=1`.
- **`guard-mcp.sh`**: Jira, Confluence and GitLab writes follow the same rule as git writes (see [Connecting company services](#connecting-company-services)).
- **Approving in the dashboard**: `permission-relay.sh` (PermissionRequest) shows Claude Code's permission prompts in the AI Office dashboard when a dashboard tab is open, with Allow / Deny, and waits up to 60s (`CLAUDE_OFFICE_APPROVE_WAIT`) before the normal prompt appears in the terminal. Deny rules and the guard hooks run before any prompt exists, so the dashboard only replaces the click. Turn it off with `{"env": {"CLAUDE_OFFICE_REMOTE_APPROVE": "0"}}` in `.claude/settings.local.json`. Plans waiting for approval can be read and approved there too (same as `/approve KEY` without notes). Only the dashboard page may do this (the backend listens on 127.0.0.1 and requires a header other sites cannot send), and `guard-bash.sh` stops Claude from calling those endpoints itself.
- **`ticket-lock.sh`**: one ticket at a time (see [Workflow](#workflow)).
- **Secrets**: commands that reference token variables (`$…_TOKEN`, `$…_PASSWORD`, `$…_DATABASE_URI`…) are blocked; tokens are only for the MCP servers.
- **The guard rails cannot be changed through the shell** (`sed -i`, `cp`, `mv`, `chmod`, `rm` on `CLAUDE.md`, `.claude/settings*.json`, hooks, agents, commands, `.mcp.json`). Hooks are invoked as `bash "<path>"`, so they work even if a checkout loses the executable bit.
- Hook tests: `make hooks-test` (190 cases).

## AI Office dashboard
A 3D low-poly farm showing every agent live (fed by `office-emit.sh`): each session is a barn, each agent a cow that walks to its desk, types, reads, visits the Jira board or the milk tanks (DB), and shows "! Needs you" when it waits for you. The page is in Vietnamese by default (VI / EN switch at the top), shows only the barn of the open ticket (toggle "One barn / All barns"), and has a "Waiting for you" list where you answer permission prompts and approve plans.
```bash
make office                      # http://127.0.0.1:5173
tools/office/scripts/replay.sh   # demo without Claude Code
```
Details: [tools/office/README.md](tools/office/README.md).

## Personal overrides
Put them in `.claude/settings.local.json` (gitignored), for example `{"disabledMcpjsonServers": ["gitlab"]}` to turn a server off on your machine, or `{"env": {"CLAUDE_OFFICE_DISABLED": "1"}}` to stop the dashboard feed (`CLAUDE_OFFICE_URL` points it elsewhere). Tokens go in `.env`.

## Switching to MySQL
1. In `.mcp.json`, replace the `db` server with a read-only MySQL MCP server; **keep the name `db`** so `mcp__db__*`, the `mcp__db__.*` matcher, and the agent frontmatter keep working. Its SQL parameter must be named `sql`, `query`, `queries`, `statement(s)`, `*_sql`, or `*_query` for `guard-sql.sh` to read it.
2. Add `"env": {"GUARD_SQL_DIALECT": "mysql"}` to `.claude/settings.json`, so `guard-sql.sh` uses MySQL rules (`#` comments, `\` escapes, `"..."` strings, `` `...` `` identifiers).
3. Create a read-only user instead of running `readonly-role.sql`:
   ```sql
   CREATE USER 'ai_readonly'@'%' IDENTIFIED BY '<password>' WITH MAX_USER_CONNECTIONS 5;
   GRANT SELECT ON app_db.* TO 'ai_readonly'@'%';
   ```
   Limit query time with `max_execution_time` (server/session) or the MCP server's own option.
4. Update the PII masking examples in `.claude/agents/db-reader.md` to MySQL syntax (`CONCAT(LEFT(email, 2), '***')`).

## Troubleshooting
| Symptom | Fix |
|---|---|
| Every Bash command is blocked with "jq is missing" | install `jq` |
| `make office` says Go is missing although it is installed | add `/usr/local/go/bin` to `PATH` |
| An MCP server shows *Pending approval* | trust the folder when starting `claude`, or `claude mcp reset-project-choices` and start again |
| `/mcp` shows `atlassian` or `gitlab` as failed | fill in the keys in `.env` (the error says which one is empty), check `uv` / `npx` are installed and the proxy settings, then `/mcp` → reconnect |
| db-reader cannot connect | check `AI_READONLY_DATABASE_URI` in `.env` and that `uv` is installed |
| Claude does not see a repo | check that it was copied with its `.git` folder and sits at most 4 folders deep in `services/`, then start a new session and look at `.claude/context/repos.md` |
| Shipping created no MR for a repo | the remote has no `dev`/`stg` branch, or `origin` is not on GitLab; see `.claude/work/<KEY>/ship-log.md` |
| The Jira comment was not posted | `READ_ONLY_MODE=true` in `.env`, or the Atlassian server is down; the text is in `.claude/work/<KEY>/jira-comment.md` |
| `/ticket` says another ticket is still open | finish it (`/implement` ends with `/ship`, which closes it) or close it with `/drop KEY` |
| A permission prompt takes up to a minute to appear in the terminal | a dashboard tab is open and waits for your answer there; answer it there, close the tab, or set `CLAUDE_OFFICE_REMOTE_APPROVE=0` |
| A hook blocks something legitimate | read the reason on stderr; add a case to `.claude/hooks/tests/run-guard-tests.sh`, then adjust the hook |
