---
name: implement-feature
description: Implement a feature from requirement to verified diff in ten steps.
argument-hint: '[feature or issue]'
disable-model-invocation: true
---

Feature: $ARGUMENTS

This asks you to implement. If the owner should approve a design first, `/phase-task` is the gated form. A small, obvious change doesn't need every step.

1. Understand the requirement: behaviour, acceptance and what is out of scope. Ask only what you can't settle from the task, the PRD or the code.
2. Inspect the related features, contracts and tables, and the records that govern them.
3. Name the affected workspaces and any new public export (`gate-a-review`).
4. Evaluate architecture and dependencies (`vertical-slice-design`, `architecture-review`, `dependency-evaluation`).
5. State the smallest plan that delivers it, with its tests.
6. Implement with the skill of each layer. Delegate to a specialist agent only when its focus adds something.
7. Add or update tests (`testing-strategy`), and see new ones fail without the change.
8. Validate (`verify-change`).
9. Review the whole diff (`/review-change` describes how).
10. Update documents and records (`documentation-maintenance`, `record-decision`).

End with what changed, check results, what is not proven and the commit plan (`commit-plan`).
