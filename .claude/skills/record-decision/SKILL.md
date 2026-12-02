---
name: record-decision
description: Record an owner-approved decision as a new ADR or a dated amendment in CaseLens. Use when a recorded decision is superseded, an exception is approved or a Gate A approval must be written down.
---

Write only what the owner approved. Authority and supersession are in the root `CLAUDE.md`.

Choose the form:

- A dated amendment, appended to the ADR it changes: `## Amendment (YYYY-MM-DD): <subject>`. Use it for an exception, a refinement or an added record.
- A new ADR, `docs/adr/NNNN-<kebab-case>.md`, for a new decision or one that replaces another: `# ADR NNNN — Title`, `- Status: Accepted (<phase>, <date>). <what it implements or supersedes>`, then `## Context`, `## Decision`, `## Consequences`.

Rules:

- Never edit the text of an accepted ADR to make it look as if something else had been decided. Appending is the only change.
- Say what is replaced, why, and what enforces the new rule. If nothing does, write that.
- Change the enforcing rule and its tests in the same change.
- State only what you verified; name the limits.
- Link a new ADR from the ADR list in the root `README.md`.
