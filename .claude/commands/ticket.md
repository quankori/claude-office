---
description: Fetch a Jira ticket, have ticket-analyst write the plan (with db-reader if numbers are needed), save it under .claude/work/KEY/, then STOP for approval.
argument-hint: <JIRA-KEY>
---

Write the plan for ticket **$0**.

## Steps
1. **Validate the KEY**: upper-case `$0`; it must match `^[A-Z][A-Z0-9]+-[0-9]+$`. Wrong or empty → print the usage `/ticket ABC-123` and stop.
2. **Existing work**: if `.claude/work/<KEY>/plan.md` already says `Status: APPROVED`, ask the user whether to re-plan (re-planning drops the approval). Never overwrite it silently.
3. **Fetch the ticket** with the `atlassian` MCP server, read-only tools only: `jira_get_issue` (comments, links, sub-tasks), `jira_search` for related issues, `confluence_get_page` for linked pages. If the user replaced the server with the official Atlassian remote one, the equivalents are `getJiraIssue` / `searchJiraIssuesUsingJql` / `getConfluencePage`.
   - Collect: summary, type, status, priority, labels/components, parent/epic, description, ACs (dedicated field or inside the description), comments (latest ≤ 20), sub-tasks, linked issues (key + summary + status), attachment names, Confluence links, and linked GitLab merge requests if the ticket mentions any (read with the `gitlab` server).
   - MCP error or server not connected → stop and tell the user: fill in `JIRA_URL` and the token in `.env` (see `env.example`), then run `/mcp` to reconnect. Never try to read `.env` yourself.
4. **Write `.claude/work/<KEY>/ticket.md`**: a header (KEY, link, summary, type, status, priority, fetched-at) followed by the items from step 3; keep description/ACs/comments verbatim (drop personal details such as emails).
5. **Call the `ticket-analyst` subagent** with a self-contained prompt: KEY, the path to `ticket.md`, the template `.claude/templates/plan.md`, the repo index `.claude/context/repos.md`, and a request to return the whole plan.
6. **Write `.claude/work/<KEY>/plan.md`** verbatim from the analyst's output. Make sure it starts with `Status: WAITING_APPROVAL` and its last line is `STATUS: WAITING_APPROVAL`.
7. **DATA QUESTIONS**: if section 10 of the plan has questions (not "None"):
   1. Call the `db-reader` subagent with the DQ-n list (verbatim) and the suspected tables.
   2. Write its answers to `.claude/work/<KEY>/data-answers.md`.
   3. Call `ticket-analyst` again with `ticket.md`, the draft `plan.md`, and `data-answers.md`, asking it to update the plan from the numbers.
   4. Overwrite `plan.md`. One round only; unanswered DQs stay in the plan.
8. **Summary for the user (≤ 20 lines)**: title; number of ACs; affected repos; the chosen option (one line); whether there are migrations/events/config changes; top 3 risks; open questions; the path to `plan.md`; how to approve: `/approve <KEY> [notes]`.
9. **STOP.** No branches, no code changes, no other agents.
