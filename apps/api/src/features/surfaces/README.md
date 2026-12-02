# Feature slice: surfaces

Validated surface documents built from the closed component catalog (spec 4.1, 9.2).

- `service.ts` — `publishSurface` and `patchSurface` validate with the catalog (envelope, graph, props, size limits), write the `surfaces` row and the `surface.snapshot` or `surface.patch` event in one transaction, and return structured issues instead of throwing. Stored documents are the parsed result, so unknown keys never persist. The browser's copy is never consulted; revisions are assigned by the server.
- `repository.ts` — organization-scoped queries over `surfaces` (`organizationId` first, in every `WHERE`).
- `index.ts` — the slice's only public surface.

There are no surface routes: the browser receives surfaces through the snapshot and the event stream.
