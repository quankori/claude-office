<!-- Filled by /ship and posted to the Jira ticket (Markdown; the Atlassian server converts it).
     Short enough to read in a minute. Every claim comes from plan.md, test-report.md, review.md or the MRs.
     Drop this comment block when filling it in. -->
## {{KEY}}: ready for review

### 1. Solution
{{One or two sentences: the problem and the chosen approach.}}

**Files changed**

| Repo | File | Change |
|---|---|---|
| {{repo}} | `{{path/to/file}}` | {{what changed, one line}} |

**Logic change**
- Before: {{current behavior, e.g. "a cancelled order can be paid again"}}
- After: {{new behavior, e.g. "cancelled is final; paying it returns 409"}}

**Production data impact:** {{None, because ... | Yes: migration / backfill / rows touched, reversible or not}}

**Notes:** {{deploy order, config or feature flags, manual steps, open review findings; "None" if none}}

### 2. Acceptance criteria and tests

| AC | Tests | Result | Reason if failed |
|---|---|---|---|
| AC-1: {{short Then}} | `{{TestName}}` ({{repo/path}}) | PASS | |

### 3. Merge requests

| Repo | → dev | → stg |
|---|---|---|
| {{repo}} | {{MR link}} | {{MR link}} |

_Posted by AI Office. Nothing is merged; the MRs wait for review._
