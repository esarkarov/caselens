---
name: gate-a-review
description: Gate A review before changing the public exports of contracts, catalog or renderer, a component definition, an envelope schema or a catalog snapshot.
paths: packages/contracts/**, packages/catalog/**, packages/renderer/**
---

[ADR 0008](../../../docs/adr/0008-generative-ui-runtime.md#additive-exports-review-step) governs this. A change that stays behind the public entry needs no review.

Before writing code:

1. List every new export and every new member of an existing union or enum.
2. Stop until the owner approves the list. Export nothing outside it.
3. Additive only: nothing removed, renamed or narrowed. A JSON Schema snapshot diff is empty or only adds.
4. For a new enum member, search every consumer for exhaustive handling and report the result.
5. Record the approval, with the list and date, in the ADR of the phase that adds the exports (`record-decision` skill).

Frozen surface rules: a breaking component change means version `+ 1`, with the old one renderable for two catalog releases; a breaking envelope change means a new `schemaVersion`; a new component or prop needs an eval case that fails without it.

Snapshots: a failing snapshot test is the gate working. Show the diff before regenerating, and regenerate only after approval. Locally Vitest writes a missing snapshot without asking, so check `git status` for new files under `__snapshots__` after tests. `contracts` and `renderer` snapshot their export names in `src/index.test.ts`: the snapshot catches a change, and this review approves it.
