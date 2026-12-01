# @caselens/catalog

The closed, versioned catalog of the 16 surface components the agent may compose (catalog `2026.12`). Each component is defined once with `defineComponent`. That one definition produces the props validator, the model-facing JSON Schema and the event-route table.

- **May import:** `@caselens/contracts` and `zod`. Never React, database or agent code (`catalog-no-react`).
- **Public entry:** `src/index.ts` only.

## What it exports

- `catalog.validateSurface(input, { allowMissingChildren? })` runs three layers: the envelope (`Surface`, strict), the graph (`checkGraph`: root, missing children, cycles, shared children, orphans, depth, element count, id/key match) and per-component props (strict, so unknown props such as `onClick`, `style` or `dangerouslySetInnerHTML` are rejected, not dropped). It returns either the parsed surface, with defaults applied, or up to 20 short `{ path, code, message }` issues suitable for a repair prompt. It never throws, and hostile nesting is reported as `too_deep_json`.
- `catalog.validatePatch(input)` checks the patch envelope plus the props of every upserted element. Validate the graph after applying the patch.
- `catalog.describeForModel()` returns, per component, the type, version, description, child policy, event routes and the JSON Schema of the props (input side, so defaulted props are optional).
- `applyPatch(surface, patch)` is a pure reducer. It checks `rev` (`RevMismatchError`) and `surfaceId`, shares the structure of untouched elements and refuses `__proto__`, `constructor` and `prototype` paths and ids (`PatchError`). `setPointer` and `readPointer` use own-property lookups only.
- `buildFallbackSurface(caseSummary, { surfaceId })` builds a fixed template surface (heading, notice, case facts) for when the agent's output can't be repaired. The template is validated on every call.
- `eventRoute(def, event)` returns the route declared for an event, or `undefined` for undeclared ones.

`Unsupported` is a renderer-internal fallback and is not in the model-facing list.

## Freezing

`src/__snapshots__/` holds one JSON Schema snapshot per component plus the surface and patch envelopes. Changing any prop, event or description fails `pnpm test` until the snapshot is updated on purpose (`vitest -u`). Adding an optional prop keeps `v`; a breaking change needs `v + 1`. The snapshot files are generated, so Prettier ignores them.
