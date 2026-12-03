---
name: review-change
description: Review the current change in eight steps and report prioritized findings.
argument-hint: '[paths or topic]'
disable-model-invocation: true
---

Scope: $ARGUMENTS (when empty, everything uncommitted)

Change nothing. Criteria and severities are in `code-review`.

1. Inspect the diff: `git diff HEAD` and the untracked files of `git status --short --untracked-files=all`.
2. Understand the affected feature and what the change is meant to do.
3. Check correctness.
4. Check security (`security-review`) when the change touches a trust boundary.
5. Check TypeScript quality (`typescript-best-practices`).
6. Check architecture (`architecture-review`).
7. Check tests (`testing-strategy`).
8. Report findings, most severe first.

For a large or risky change, write the diff, untracked files included, to a file in the scratchpad and give its path to `code-reviewer`, and to `security-engineer` when step 4 applies. Check their findings against the code before you pass them on.
