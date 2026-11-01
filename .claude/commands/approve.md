---
description: Approve a ticket's plan - apply the reviewer's notes if any, set Status APPROVED, and write approval.md.
argument-hint: <JIRA-KEY> [notes]
disable-model-invocation: true
---

Approve a plan. Arguments: `$ARGUMENTS` (first token is the KEY, the rest are the approval notes, possibly empty).

- Approver (git user.name): !`git config user.name || echo unknown`
- Time: !`date '+%Y-%m-%d %H:%M:%S %z'`

## Steps
1. Upper-case the KEY and check it matches `^[A-Z][A-Z0-9]+-[0-9]+$`. No `.claude/work/<KEY>/plan.md` → tell the user to run `/ticket <KEY>` first and stop.
2. Plan already `Status: APPROVED`:
   - no new notes → say it is already approved and stop;
   - new notes → continue with step 3 and **append** a new entry to `approval.md` (keep the history).
3. **Apply the notes** (if any) to the plan:
   - Notes that pick an option, answer an open question, or tweak details → make the smallest edits to the relevant sections and add a `## Approval notes` section (just before the final `STATUS:` line) quoting the notes verbatim.
   - Notes that change the scope substantially (add/remove repos, switch to an option that was not analyzed, add migrations/events) or contradict the plan → **do not approve**: explain briefly, suggest re-running `/ticket <KEY>` or clarifying, and stop.
4. Set the first line to `Status: APPROVED` and the last line to `STATUS: APPROVED` in `plan.md`.
5. Create/update `.claude/work/<KEY>/approval.md`:
   ```
   # Approval <KEY>

   ## <time>
   - Approver: <git user.name>
   - Time: <time>
   - Plan: .claude/work/<KEY>/plan.md
   - Notes: <verbatim, or "none">
   - Changes applied to the plan: <summary, or "none">
   ```
6. Report in 2–3 lines: approved, changes applied (if any), next step `/implement <KEY>`.
