---
description: Commit and push the ticket branch, open merge requests into dev and stg (never merge; links to open them by hand without GitLab), and post the result comment on the Jira ticket (not for local tasks). Runs at the end of /implement; type it yourself to retry or to ship after APPROVE_WITH_CHANGES.
argument-hint: <KEY>
disable-model-invocation: true
---

Ship ticket **$0** (KEY = `$0` upper-cased). Working folder: `.claude/work/<KEY>/`.

Typing `/implement` or `/ship` is the user's request for exactly these writes, and `git-intent.sh` records them for this message: commit and push of the ticket branch, merge requests into the target branches, one comment on the ticket. Nothing else: **never merge, approve, or rebase an MR**, never force-push, never push to another branch, never change the ticket's status or fields. If the git-intent line for this message does not list `commit`, `push` and `pr`, the user opted out: stop and say so.

Target branches for the merge requests: **`dev`, `stg`**. Shared branches that are never committed on or pushed to: `dev`, `stg`, `sbx`, `prd`, `main`, `master`.

**What is set up decides what ships** (the session-start `Integrations:` line says which services have keys in `.env`):
- **GitLab off** (the line says GitLab off and there are no `mcp__gitlab__*` tools): commit and push as usual, open no merge requests, and give links to open them by hand (step 5). GitLab on but no `mcp__gitlab__*` tools → the server did not connect: that is a failure (step 5), not "off".
- **Local task** (KEY is `TASK-` + 12 digits, no Jira behind it): no ticket comment; the same text is written to `jira-comment.md` as the result report (step 6).
- **Jira off** for a Jira ticket: the comment is written to `jira-comment.md` for the user to paste (step 6).
- **A repo without an `origin` remote**: commit only (step 4).

## 1. Preconditions (any failure → stop before writing anything, say why)
- `plan.md` says `Status: APPROVED`; `state.md` lists the git repos, branches and base SHAs.
- `test-report.md` ends with `QA_RESULT: PASS`.
- `review.md` has `VERDICT: APPROVE`. `APPROVE_WITH_CHANGES` is accepted only when the user typed `/ship` (they accept the open findings, which go into the MR and the comment). `BLOCK` → stop.

## 2. Branch and file check, every git repo in `state.md` before any commit
1. `cd <repo> && git branch --show-current` must equal the branch in `state.md`. A shared branch (list above) or an empty result (detached HEAD) → **stop for all repos** and report. `guard-bash.sh` also blocks commits on and pushes to `dev`/`stg`/`sbx`/`prd`.
2. `git status --porcelain`. Stop and ask if a file looks like a secret (`.env*`, `*.pem`, `*.key`, credentials), is a build artifact or bigger than 5 MB, or lies outside the plan's affected paths.
3. Nothing to commit and nothing unpushed (`git log @{u}..` empty, or no upstream and no commits since the base SHA) → skip that repo.

## 3. Commit (per git repo)
- Stage the listed files by name: `git add -- <file> ...`; never `git add -A` or `git add .`.
- Message: `<type>(<KEY>): <summary>` (`fix` for Bug tickets, `feat` otherwise), a blank line, 2–5 bullets of what changed, then `Refs: <KEY>`. For a local task the key exists only on this machine: `<type>: <summary>` and no `Refs:` line. Use `git commit -F - <<'EOF' … EOF`.
- Never `--amend` or `--no-verify`. A failing pre-commit hook → stop and report its output; do not retry with changes of your own.

## 4. Push (per git repo)
- No `origin` remote (`git remote get-url origin` fails) → nothing to push to: the repo ships as a local commit; report "local only, no remote" and skip its MRs.
- Otherwise `git push -u origin <feature branch>`, with the branch named explicitly. Rejected (non-fast-forward, protected branch, hook) → stop and report; never force, pull, or rebase.

## 5. Merge requests: create only, never merge
For each pushed repo and each target branch:
1. Host and project path from `git remote get-url origin` (`git@host:group/sub/repo.git` or `https://host/group/sub/repo.git` → `host`, `group/sub/repo`).
2. Target missing on the remote (`git ls-remote --heads origin dev stg`) → skip that MR and report.
3. **Give a link to open the MR by hand instead of creating it** when GitLab is off (see the top of this file) or the remote is not on GitLab (e.g. GitHub): GitLab `https://<host>/<path>/-/merge_requests/new?merge_request%5Bsource_branch%5D=<branch>&merge_request%5Btarget_branch%5D=<target>`; GitHub `https://github.com/<path>/compare/<target>...<branch>?expand=1`; any other host: no link, "open it on <host>". These count as handled in step 7.
4. GitLab is on but there are no `mcp__gitlab__*` tools, or a call fails → stop the MRs, report "GitLab is set up but not connected: check `/mcp`, then `/ship <KEY>`", and do not write `done.md`.
5. An open MR for the same source and target already exists (`list_merge_requests` with `source_branch`, `target_branch`, `state: opened`) → reuse its link; the push already updated it.
6. Otherwise `create_merge_request`: `project_id` = the project path, `source_branch` = the feature branch, `target_branch` = `dev` / `stg`, title `<KEY>: <ticket summary>` (local task: the task title), description = sections 1 and 2 of the result comment (step 6) plus the ticket link (none for a local task), and `remove_source_branch: false` (the other MR still needs the branch).
7. Never call `merge_merge_request`, `approve_merge_request`, or `rebase_merge_request`.

## 6. Comment on the Jira ticket
1. Fill `.claude/templates/jira-comment.md` from `plan.md` (chosen option, files, logic before/after, migrations and data changes, deploy order), `test-report.md` (AC → tests → result), `review.md` (open findings), and the MR links from step 5 (or the links to open them by hand, marked "open by hand", or "local only"). Leave out the **Notes:** line when there is nothing to note, and add no footer line. Write it to `.claude/work/<KEY>/jira-comment.md`.
2. **Local task** → stop here: there is no ticket to comment on, and `jira-comment.md` is the result report.
3. Post it once with `jira_add_comment` (issue `<KEY>`, the Markdown body). If `ship-log.md` already records a comment for the same MR links and results, do not post again.
4. Jira is off, the Atlassian server fails, or the tool is missing → say so; the text stays in `jira-comment.md` for the user to paste.

## 7. Log and report
- Write `.claude/work/<KEY>/ship-log.md`: time, per repo the commit SHA and title, push result, MR links per target (or "open by hand: <link>", "local only", "skipped: <why>"), and whether the comment was posted.
- When every repo is committed and either pushed with its MRs handled (created, reused, or a link to open by hand; a target skipped because the branch does not exist still counts) or local only, write `.claude/work/<KEY>/done.md` (time, MR links). This closes the ticket: only one ticket is open at a time (`ticket-lock.sh`), and the next one can start now. If something failed, do not write it; the ticket stays open for `/ship <KEY>` again or `/drop <KEY>`.
- Report to the user (≤ 25 lines): a table `Repo | Branch | Commit | MR → dev | MR → stg`; the Jira comment (posted / failed / not a Jira ticket); open review findings; anything skipped and why; whether the ticket is closed. End with: "MRs created, nothing merged." (no MR created: "Pushed, nothing merged: open the MRs with the links above"; local only: "Committed locally, nothing pushed").

If anything fails midway, stop there. Do not undo what already succeeded; report exactly which repos were committed, pushed, and which MRs exist.
