# Feature slice: surfaces

Validated surface documents built from the closed component catalog (spec 4.1, 9.2).

- `service.ts` — `publishSurface` and `patchSurface` validate with the catalog (envelope, graph, props, size limits), write the `surfaces` row and the `surface.snapshot` or `surface.patch` event in one transaction, and return structured issues instead of throwing. Stored documents are the parsed result, so unknown keys never persist. The browser's copy is never consulted; revisions are assigned by the server.
- `order-references.ts` — what the catalog can't check (GA-4, GA-5): a reference leads to the order of this session, and a questioned date is one of the counted weekdays. It runs at a publish and, on the resulting view, at a patch, in the same transaction; a failed check stores nothing.
- `repository.ts` — organization-scoped queries over `surfaces` (`organizationId` first, in every `WHERE`).
- `index.ts` — the slice's only public surface.

There are no surface routes: the browser receives surfaces through the snapshot and the event stream.

Origin (UI milestone M9b): `publishSurface(context, input, origin, tx?)` stores the origin its caller in the server gives in the `surface.snapshot` payload, never one from the input. `patchSurface` refuses a patch while the stored view is a CaseLens template (stored or derived through `events`), before the `baseRev` check, with one issue, `not_patchable` at `/baseRev`: "This view cannot be patched. Publish a complete view instead." `NotPatchable` is its code's type, for the executor ([ADR 0010 amendment](../../../../../docs/adr/0010-agent-integration.md#amendment-2026-12-24-the-fallback-says-why-and-a-template-is-never-patched-m9b-b78-r-2)).
