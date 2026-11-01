---
description: Independent compat-reviewer review of a ticket or of one or more repos.
argument-hint: [JIRA-KEY | repo-path-or-name...]
---

Independent review. Arguments: `$ARGUMENTS`.

## Scope
Repos come from `.claude/context/repos.md`.
- **Empty** → every repo that is on a non-default branch or has uncommitted changes (`cd <repo> && git status --porcelain` and `git branch --show-current`). None → say so and stop.
- **Matches `^[A-Za-z][A-Za-z0-9]+-[0-9]+$`** → a KEY (upper-cased): repos from `.claude/work/<KEY>/state.md`, otherwise from the plan's `Affected repos` table.
- **Anything else** → repo paths or repo names; match each against the index (full path or last folder name). Unknown → say so and skip it. A sub-project is reviewed inside the git repo that contains it; the arguments narrow the paths to review.

## Run
1. ≤ 6 repos → one `compat-reviewer`. More → groups of ~5, several `compat-reviewer` calls **in the same message** to run in parallel.
2. Reviewer prompt: repo paths, base SHAs (from `state.md` if present), and the paths to `plan.md` and `test-report.md` if they exist.
3. Write the report:
   - With a KEY → `.claude/work/<KEY>/review.md` (rename an existing one to `review-<YYYYMMDD-HHMM>.md` first).
   - Without a KEY → `.claude/work/_reviews/<YYYYMMDD-HHMM>-<repo1>[-<repo2>...].md`.
   - Several groups → merge into one report; the overall verdict is the most severe one.
4. Summary (≤ 15 lines): verdict, finding counts per severity, the top BLOCKER/MAJOR findings (one line each, with path:line), report path.

No code changes, no commits.
