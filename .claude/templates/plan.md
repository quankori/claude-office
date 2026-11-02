# Plan {{KEY}}: {{Ticket title}}

Status: WAITING_APPROVAL
Ticket: {{Jira link | local task, no Jira: documents/KEY/task.md}}
Author: ticket-analyst · {{YYYY-MM-DD}}
Sources: .claude/work/{{KEY}}/ticket.md{{, documents/KEY/<file>.md ...}}{{, data-answers.md}}

## 1. Summary
<!-- 3–5 lines: the problem, the chosen option, the scope (repos; migrations/events or not). -->

## 2. Acceptance criteria
| ID | Given | When | Then |
|---|---|---|---|
| AC-1 | | | |

<!-- One verifiable behavior per AC. Inferred ACs (errors, permissions, empty data, edges) are marked "(inferred)".
     Ambiguous original ACs → write your interpretation here and put the question in section 11. -->

## 3. Affected repos and code
| Repo path | Type (go/fe/other) | Role in this change | Evidence (path:line) |
|---|---|---|---|

## 4. Consumer tracing
| What changes (API/event/table/config) | Producer / owner | Consumer | Evidence (path:line) | Impact |
|---|---|---|---|---|

## 5. Options
### Option A: {{name}}
- Description:
- Pros:
- Cons / risks:
- Effort:

### Option B: {{name}}

### Chosen: {{A/B/C}}
Why:

## 6. Detailed design
### 6.1 Backend
<!-- Per repo: packages/files to change, handler/service/repository, request/response contract,
     validation, error responses, reference pattern (path). -->

### 6.2 Frontend
<!-- Route/page, components, query keys, mutations + keys to invalidate, Zustand store (if any),
     loading/empty/error states, new fields tolerate undefined. -->

### 6.3 Migrations
<!-- expand → backfill → contract; up/down statements; estimated rows; locks; batched backfill. -->

### 6.4 Events / messages
<!-- Topic, old → new schema (fields added only), idempotency key, how old consumers behave. -->

### 6.5 Config / feature flags

## 7. Test plan per AC
| AC | Level (unit/integration/e2e) | Repo path | Test case | Data / edge mocks |
|---|---|---|---|---|

## 8. Deploy order & rollback
1.

Rollback:

## 9. Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|

## 10. DATA QUESTIONS
<!-- Questions that need DB numbers, answered by db-reader. None → write "None".
     Each: DQ-n · question · why it matters · suspected tables. -->

## 11. Open questions
<!-- Questions for PO/BA/the approver. None → write "None". -->

## Affected repos
<!-- /implement reads this table to create branches and assign work. Only paths that will change.
     Paths come from .claude/context/repos.md (a repo path or a sub-project path). -->
| Repo path | Type | Owner agent |
|---|---|---|
| services/{{path}} | go | backend-go |
| services/{{path}} | fe | frontend-react |

STATUS: WAITING_APPROVAL
