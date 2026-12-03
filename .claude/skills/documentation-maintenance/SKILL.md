---
name: documentation-maintenance
description: Keep guides, READMEs, decision records and the agent environment true to the code. Use after a change to behaviour, layout, commands or conventions.
---

# Documentation maintenance

## Purpose

Each fact is stated once, in its proper place, and matches the implementation.

## When to use

After a change that a document describes, when you find documentation that is wrong, or when agents, skills or hooks change.

## Workflow

1. Search the repository for the names, paths, commands and claims you changed.
2. Find the source of truth for each in [documentation governance](../../../docs/claude-code/documentation-governance.md).
3. Update living documents to describe what is implemented now. Link instead of repeating.
4. For a decision that changed, use `record-decision`: a dated amendment or a new ADR. Accepted text stays as it is.
5. Say which statements are superseded, where a reader would meet them.
6. Run `pnpm test` (for the Claude Code files it checks links, paths and catalogs) and `pnpm format:check`.

## CaseLens conventions

- ADRs and dated audits are history. Guides, READMEs and `CLAUDE.md` are current.
- A proposal nobody approved binds nobody; label it as a proposal.
- A new or removed agent or skill changes its catalog in `docs/claude-code/` in the same change.
- Every line of an always-loaded file costs context in every session; put depth in a document that is read on demand.
- `docs/spikes/` records experiments and isn't updated.

## Common mistakes

- Rewriting accepted ADR text so that it agrees with new code.
- Documenting planned behaviour as if it existed.
- Copying a rule into a second file where it will drift.
- Claiming verification that didn't happen.

## Deliverables

Documents updated, claims removed or marked superseded, records written, check results and remaining doubts.

## Official documentation

[Claude Code memory and CLAUDE.md](https://code.claude.com/docs/en/memory), [skills](https://code.claude.com/docs/en/skills).
