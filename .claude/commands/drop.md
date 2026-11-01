---
description: Close a ticket without shipping it (abandon or park it), so another ticket can start. Keeps its files.
argument-hint: <JIRA-KEY> [reason]
disable-model-invocation: true
---

Drop a ticket. Arguments: `$ARGUMENTS` (first token is the KEY, the rest is the reason, possibly empty).

Only one ticket is open at a time (`.claude/hooks/ticket-lock.sh`): a ticket stays open until `/ship` writes `done.md` or this command writes `dropped.md`.

## Steps
1. Upper-case the KEY and check it matches `^[A-Z][A-Z0-9]+-[0-9]+$`. No `.claude/work/<KEY>/` folder → say so and stop.
2. Already closed (`done.md` or `dropped.md` exists) → say which one and stop.
3. Write `.claude/work/<KEY>/dropped.md`:
   ```
   # Dropped <KEY>
   - Time: <YYYY-MM-DD HH:MM:SS ±zzzz>
   - By: <git config user.name>
   - Reason: <reason, or "none given">
   - State when dropped: <plan status, branches from state.md if any>
   ```
4. Do not delete anything: the plan, branches and uncommitted changes stay as they are. If a repo in `state.md` has uncommitted changes, list them so the user can decide; never stash, reset or switch branches.
5. Reply in ≤ 6 lines: the ticket is closed, what was left behind (branches, uncommitted files), and that a new ticket can start with `/ticket <KEY>`.
