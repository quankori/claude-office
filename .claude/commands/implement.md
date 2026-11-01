---
description: Execute an approved plan - create branches, QA writes tests first, backend-go and frontend-react in parallel, QA verifies, compat review. No commit/push.
argument-hint: <JIRA-KEY>
disable-model-invocation: true
---

Execute the approved plan for **$0**. Working folder: `.claude/work/<KEY>/` (KEY = `$0` upper-cased).

## 1. Approval gate
- No `approval.md`, or `plan.md` lacks `Status: APPROVED` → say "not approved yet, run `/approve <KEY>`" and **stop**.
- Read `plan.md` and its **Affected repos** table (repo path, type go/fe, owner agent). Check every path against `.claude/context/repos.md`: each one is a repo or a sub-project of a repo. Empty table or unknown path → stop and report.
- The **git repo** of a path is the repo itself, or for a sub-project the repo that contains it (the `Git repo` column). Several paths in the same git repo share one branch.

## 2. Branches
Branch name `feature/<KEY>-<slug>`: slug from the ticket title, lower-case, ASCII only (strip accents), `[a-z0-9-]`, ≤ 40 characters, no leading/trailing `-`.

For every **git repo** involved (each one once, even if several affected paths live in it):
1. `cd <repo> && git status --porcelain` must be empty. Any repo with uncommitted changes → **stop everything**, list the repos and files, create no branches anywhere.
2. Default branch: `git symbolic-ref --short refs/remotes/origin/HEAD` (strip `origin/`), else `main`, then `master`.
3. Branch exists → `git switch feature/<KEY>-<slug>` (resume). Otherwise `git switch -c feature/<KEY>-<slug> <default>`. Do not fetch/pull unless the user asks.
4. Write `.claude/work/<KEY>/state.md`: table `Git repo | Mode | Default branch | Base SHA (git rev-parse HEAD after branching) | Branch | Affected paths | Agent(s)`.

## 3. QA writes tests first
Call `qa-automation` with `mode=write`, KEY, the affected paths, and the plan path. Expected: new tests FAIL (or do not compile yet) and `test-plan.md` exists. If they PASS from the start, note it and ask QA why (AC already met, or a wrong test) before going on.

## 4. Dev in parallel
Call `backend-go` (for go paths) and `frontend-react` (for fe paths) **in the same message** so they run in parallel; only call the agent(s) that have work. Prompt for each: KEY, assigned repo paths, `plan.md`, `test-plan.md`, a reminder not to touch QA's test files and not to commit.

## 5. QA verify (at most 3 fix rounds)
1. Call `qa-automation` with `mode=verify` → `test-report.md`.
2. `QA_RESULT: PASS` → step 6.
3. FAIL:
   - `IMPL_BUG` / `REGRESSION` → send the failures (quoted from the report) to the owner agent of that path; different owners run in parallel.
   - `TEST_BUG` → QA fixes it in the next verify, with a reason.
   - `ENV` → no loop; put it in the report for the user.
   - `FLAKY` → rerun once in the next verify.
4. Still failing after 3 rounds → stop looping, go to step 7, say so clearly.

## 6. Compat review (at most 2 fix rounds)
1. Call `compat-reviewer` with KEY, the repo paths, `plan.md`, `state.md`, `test-report.md`. Write its output to `.claude/work/<KEY>/review.md`.
2. `VERDICT: BLOCK` → send the BLOCKER (and MAJOR) findings to the owner agents → QA verifies again → review again. At most 2 rounds; still BLOCK → stop and report.
3. `APPROVE_WITH_CHANGES` → do not loop on your own; list the MAJOR findings in the report for the user to decide.

## 7. Report
Write `.claude/work/<KEY>/summary.md`, then report to the user (≤ 30 lines):
- Per git repo: branch and `git diff --stat` (including new untracked files).
- AC → PASS/FAIL table.
- QA result and number of fix rounds; review verdict and open findings.
- Deploy order (from the plan, updated by the review) and manual steps (migrations, config, flags).
- A suggested commit message per git repo: `feat(<KEY>): <short description>`.
- Closing line: "Nothing committed or pushed. Tell me when you want to commit."

## Constraints
- **No git writes beyond creating the ticket branch.** Never commit, push, open a PR, merge, rebase, reset, stash, or restore, and never chain them after a green test run. If the user later asks to commit or push, follow `CLAUDE.md` → "Git writes" for that one request.
- If the plan needs a scope change mid-way (new repo, different option, new migration), stop, tell the user, and wait for re-approval.
- If a hook blocks a command, do not work around it; put it in the report.
