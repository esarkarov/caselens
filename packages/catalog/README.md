# @caselens/catalog

The closed, versioned catalog of the 17 surface components the agent may compose (catalog `2026.12`). Each component is defined once with `defineComponent`. That one definition produces the props validator, the model-facing JSON Schema and the event-route table.

- **May import:** `@caselens/contracts` and `zod`. Never React, database or agent code (`catalog-no-react`).
- **Public entry:** `src/index.ts` only.

## What it exports

- `catalog.validateSurface(input, { allowMissingChildren? })` runs three layers: the envelope (`Surface`, strict), the graph (`checkGraph`: root, missing children, cycles, shared children, orphans, depth, element count, id/key match) and per-component props (strict, so unknown props such as `onClick`, `style` or `dangerouslySetInnerHTML` are rejected, not dropped). It returns either the parsed surface, with defaults applied, or up to 20 short `{ path, code, message }` issues suitable for a repair prompt. It never throws, and hostile nesting is reported as `too_deep_json`.
- `catalog.validatePatch(input)` checks the patch envelope plus the props of every upserted element. Validate the graph after applying the patch.
- `catalog.describeForModel()` returns, per component, the type, version, description, child policy, event routes and the JSON Schema of the props (input side, so defaulted props are optional).
- `applyPatch(surface, patch)` is a pure reducer. It checks `rev` (`RevMismatchError`) and `surfaceId`, shares the structure of untouched elements and refuses `__proto__`, `constructor` and `prototype` paths and ids (`PatchError`). `setPointer` and `readPointer` use own-property lookups only.
- `buildFallbackSurface(caseSummary, { surfaceId })` builds a fixed template surface (heading, notice, case facts) for when the agent's output can't be repaired. The template is validated on every call.
  - Since M9b it takes `reason` (`model_off` or `view_failed`), and the notice says why CaseLens made the view and that it holds no analysis and no proposed action (R-2, [ADR 0010 amendment](../../docs/adr/0010-agent-integration.md#amendment-2026-12-24-the-fallback-says-why-and-a-template-is-never-patched-m9b-b78-r-2)).
  - Since M13 the notice is titled "No analysis in this view" for both reasons.
- `eventRoute(def, event)` returns the route declared for an event, or `undefined` for undeclared ones.

`Unsupported` is not a catalog component. It is the fallback `@caselens/renderer` shows for unknown `type@v`, invalid props or render errors, so the model never sees it.

`Metric` measures only `{ kind: 'count' }`, the dataset's server-side row count. A browser component sees one page and can't aggregate the whole set. `ApprovalCard` and `DraftEditor` props are unchanged, but the renderer shows a server-written effect summary (`describeAction`) next to the model's rationale ([ADR 0008](../../docs/adr/0008-generative-ui-runtime.md)).

`WeekdayCount` and the optional `orderDatasetId` of `Timeline` (GA-4, GA-5) refer to the stored order. The catalog checks only their form: that the reference is this case's order, and that a questioned date is a counted weekday, needs the stored row, so `apps/api` checks it (`features/surfaces/order-references.ts`).

## Freezing

`src/__snapshots__/` holds one JSON Schema snapshot per component plus the surface and patch envelopes. Changing any prop, event or description fails `pnpm test` until the snapshot is updated on purpose (`vitest -u`). Adding an optional prop keeps `v`; a breaking change needs `v + 1`. The snapshot files are generated, so Prettier ignores them.

**Gate A (frozen v1):** these snapshots are the contract the agent is built against. Adding a component or prop needs an eval case that fails without it (spec 10.1), and old versions stay renderable for two catalog releases ([ADR 0008](../../docs/adr/0008-generative-ui-runtime.md)).
