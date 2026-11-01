# Review {{KEY or list of repos}}

Verdict: {{APPROVE | APPROVE_WITH_CHANGES | BLOCK}}
Reviewer: compat-reviewer · {{YYYY-MM-DD HH:MM}}
Plan: {{.claude/work/KEY/plan.md or "none"}}

## Scope
| Repo path | Base (merge-base) | Head | Uncommitted changes | Files changed | +/- |
|---|---|---|---|---|---|

## Summary
<!-- 3–5 lines. -->

## Findings
| ID | Severity | Area | Location (path:line) | Concrete failure scenario | Suggested fix |
|---|---|---|---|---|---|
| F-1 | | | | | |

<!-- BLOCKER: breaks or loses data on deploy/rollback → verdict BLOCK.
     MAJOR: must be fixed before merge → APPROVE_WITH_CHANGES.
     MINOR/NIT: not blocking.
     Scenario: "When <condition / deploy order>, <input> → <observable consequence>". -->

## Checklist
| # | Area | Result | Notes / finding |
|---|---|---|---|
| 1 | API contract and every consumer (incl. FE) | ✅ / ❌ / N/A | |
| 2 | Event schema: old ↔ new producers/consumers | | |
| 3 | Migrations: DROP/RENAME during rolling deploy, NOT NULL without default, large-table locks, down/rollback | | |
| 4 | Data loss: wrong WHERE, zero-value overwrite on partial update, missing transaction, races | | |
| 5 | Default behavior changes | | |
| 6 | Config and deploy order | | |
| 7 | FE ↔ BE version skew | | |
| 8 | Basic security: authz, injection, PII/secrets in logs/responses | | |
| 9 | Tests cover the ACs | | |

## Commands run
| Command | Repo path | Result |
|---|---|---|

## Suggested deploy order
1.

VERDICT: {{APPROVE | APPROVE_WITH_CHANGES | BLOCK}}
