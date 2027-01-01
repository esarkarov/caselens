# ADR 0008 — Generative UI runtime and Gate A

- Status: Accepted (Phase 3, 2026-12-01). Refines spec sections 4.1, 7.2, 9.2, 9.3 and 10.1.

## Context

Phase 3 turns the research prototype (`reference/genui-research/`) into three packages. The model is untrusted. It may only compose a closed, versioned catalog of components, and the browser must render any valid surface deterministically and survive any invalid one. Gate A freezes the contracts before the agent is built against them.

## Decision

### What lives where

| Package               | Holds                                                                                                                                                                                  | Never holds                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `@caselens/contracts` | `Surface`, `SurfaceOp`, `SurfacePatch`, `Interaction`, `ActionRef`, `EventRoute`, `LIMITS`, `Money`                                                                                    | rules that need the catalog, React                     |
| `@caselens/catalog`   | the 16 component definitions (props, children policy, events, description), `validateSurface`, `validatePatch`, `checkGraph`, `applyPatch`, `buildFallbackSurface`, JSON Schema export | React (`catalog-no-react`)                             |
| `@caselens/renderer`  | `createSurfaceStore`, the `type@version` registry, `SurfaceRenderer`, the 16 React components and the internal `Unsupported`/skeleton fallbacks, `safeHref`, money formatting          | fetching, app routes, server code, the action registry |

The renderer does no networking. The host injects `dispatch`, `loadDatasetPage`, `resolvePolicyClause`, `describeAction`, `allowedLinkHosts` and `onUnsupported`. The boundary rules `workspace-graph:packages/renderer` and `renderer-browser-only` (no `fastify`, `@fastify/*` or `next`) are tested with fixtures.

### Three validation layers, twice

1. **Envelope:** strict Zod schemas (`Surface`, `SurfacePatch`) with bounded JSON, element-id rules and a nesting guard.
2. **Graph:** root present, no cycles, no shared children, no orphans, depth ≤ 8, ≤ 300 elements, ≤ 50 children.
3. **Props:** each element's props parse strictly against its `type@v` definition, so unknown props (`onClick`, `style`, `className`) are rejected.

The server will run all three before storing (Phase 4). The browser runs the envelope check in `store.replace`/`store.apply`. The graph layer is enforced structurally: depth stops at `LIMITS.maxDepth` (which also bounds a cycle), and a missing child renders a skeleton. Props are re-parsed per node. A node that fails any check renders `Unsupported` and reports through `onUnsupported`, and its siblings still render. The browser does not reject a whole surface for one bad element, because the server has already validated it and a partial screen is more useful than none.

### Rendering rules

- The only place a model string becomes code is `registry.get(\`${type}@${v}\`)`.
- One memoized node per element, each with its own `useSyncExternalStore` subscription. `applyPatch` shares untouched elements, so a patch re-renders only the changed nodes (render-count test). Visibility (`visibleWhen`) is subscribed to as a boolean, so unrelated state writes re-render nothing.
- Each node has its own error boundary, which resets when the element changes.
- The server snapshot is the client snapshot. The research renderer passed no `getServerSnapshot`, which rendered an empty page under Next.js. Server-render and hydration tests guard against it.
- Events: a component calls `emit(event, payload)`. The renderer looks the route up in the catalog (`eventRoute`) and dispatches only `data | agent | action` routes, as a parsed `Interaction` with the current `rev` and a fresh `clientEventId`. `local` and undeclared events never leave the browser, and routes never come from props.
- Form and FilterBar write submitted values with `store.setState`. This writes `surface.state` locally without changing `rev`, because `rev` belongs to the server. The server's later `setState` patch converges to the same value.
- Text is rendered only as React text children. There is no `dangerouslySetInnerHTML`, no model-provided class or style, and Tailwind classes come from enumerated maps inside the components. `safeHref` allows relative paths and allowlisted `https` hosts only, and rejects control characters, whitespace, backslashes and credentials. A rejected link renders as text with "(link removed)".
- Formatting is fixed to `en-US` and `UTC`, so server and client render the same strings.

### Versioning

- `schemaVersion` versions the envelope, `catalogVersion` (`2026.12`) the set of components, and `v` each element.
- A breaking change to a component's props or events is a new `v` (`Text@2`). Adding an optional prop keeps `v`.
- Old versions stay renderable for two catalog releases, so stored surfaces and event logs replay. The registry is keyed by `type@version` for this reason. The renderer does not reject a surface for its `catalogVersion`; the server does.

### Limits

From `LIMITS` in contracts: 300 elements, depth 8, 50 children, 4000-character strings, 100 ops per patch, 200-item arrays, 64-character keys, JSON nesting 16, 8 pointer segments.

### Money

Integer minor units plus an ISO 4217 code (`{ amountMinor, currency }`, [ADR 0007](0007-phase-2-backend.md#money)). The renderer formats them with `Intl.NumberFormat` from a decimal string built with integer arithmetic, so no float ever represents an amount. `CURRENCY_MINOR_DIGITS` is 2 for the three supported currencies.

### The two 3A amendments

1. **`Metric` measures only `{ kind: 'count' }`.** A browser component sees one page of a server-held, paged dataset, so it cannot correctly sum, min or max the whole set. The count comes from the dataset page's `rowCount`. `sum | min | max` and the `format` option were removed before the freeze. Server-computed aggregates can be added later as a new union member (an additive change). The snapshot `metric.v1.json` was regenerated on purpose.
2. **`ApprovalCard` shows a server-written effect summary.** Props are unchanged. The host provides `describeAction(action) → Promise<string | null>`. The card shows the model's `rationale` under "Agent rationale" and the server summary separately. While the summary is loading, or when it is `null` or failed, approval stays disabled and the card says "Effect summary unavailable". This follows spec 9.2: the effect summary is written by the server. Phase 6 implements the real hook; the gallery uses a stub.

### Port notes from the reference

- The reference was typechecked with TypeScript 7. The port typechecks under the repo's 6.0.3 with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`. No TS 7-only syntax was needed.
- Kept from the reference: the store-outside-React shape, the `Map.get` registry, per-node memoized subscriptions, per-node boundaries, client re-validation, `safeHref`, and the escaping, unknown-component and undeclared-event tests.
- Changed:
  - the server snapshot is now always passed;
  - `getElement` is used with own-property lookups;
  - boundaries reset on element change;
  - `Unsupported` reports through a callback;
  - `emit` validates the `Interaction` against the contracts schema;
  - `safeHref` rejects more encodings.
- The sequencer (`events.ts`) and action authorization (`actions.ts`) were not ported. They belong to Phases 5 and 6.

### Next.js and Tailwind

- `surface-renderer.tsx` carries `'use client'`. Next 16 (Turbopack) transpiles the workspace source package without `transpilePackages` ([ADR 0002](0002-package-boundaries.md)).
- Tailwind 4 only scans the app by default, so `apps/web/src/app/globals.css` adds `@source '../../../../packages/renderer/src'`. This was verified: the renderer-only classes are in the production CSS with the directive and missing without it.
- The component gallery is `src/app/dev/components/page.dev.tsx`. `next.config.ts` exports a phase function and adds the `dev.tsx` page extension only for `PHASE_DEVELOPMENT_SERVER`. Production builds therefore don't contain the route (404, verified with `next build` + `next start`), and no env read is needed in route code.

## Gate A: contracts v1 frozen

As of this ADR, the following are frozen as v1:

- the surface, patch and interaction contracts (`schemaVersion` 1);
- the 16 component definitions of catalog `2026.12`.

The JSON Schema snapshots in `packages/catalog/src/__snapshots__/` are the mechanism. Any change to a prop, event, child policy or description fails `pnpm test` until a snapshot is regenerated on purpose, and that diff is reviewed. Rules after the freeze:

- A breaking change to a component means `v + 1`, with the old version kept renderable for two catalog releases.
- A breaking envelope change means a new `schemaVersion`.
- **Adding a component or prop requires an eval case that fails without it** (spec 10.1). The catalog stays at 16 until such a case exists.

### Additive exports (review step)

Added 2026-12-02 ([ADR 0011](0011-sse-gateway.md)). The public entries of `contracts`, `catalog` and `renderer` are frozen. An addition goes through these steps:

1. **List first.** Before writing code, the proposal names every new export and every new member of an existing union or enum.
2. **Owner approval.** Nothing outside the approved list is exported.
3. **Additive only.** No existing export, prop, field or member is removed, renamed or narrowed. A JSON Schema snapshot diff is empty or only adds.
4. **Enum members.** A new member of an existing enum counts as additive only after every consumer has been searched for exhaustive handling, and the result is reported.
5. **Record.** The approval, with the list and its date, goes into the ADR of the phase that adds the exports.

Only `catalog` has snapshots. For `contracts` and `renderer` this review is the mechanism.

## Consequences

- Phase 4 builds the agent's UI tools against frozen schemas and `describeForModel()`.
- Phase 5 adds the sequencer and SSE client to the renderer package and calls `store.replace`/`store.apply`. `RevMismatchError` and `PatchError` are re-exported from `@caselens/renderer`, so the web app, which may import the catalog only for types, can handle them.
- Phase 6 supplies the real `describeAction`, and `decideAction` stays on the server.
- `loadDatasetPage` takes a third argument, `limit`, so each component's `pageSize` reaches the server.
- jsdom can't check contrast or layout. The per-component axe runs disable `color-contrast` and only cover structure. The Playwright axe run on the gallery covers the rest.

## Amendment (2026-12-03): export snapshots for `contracts` and `renderer`

Both packages will snapshot the sorted export names of `src/index.ts`, so a removed or renamed export fails `pnpm test`; additions still need the review above.
Not in place yet: it is the first commit of the Phase 6 Gate A review ([roadmap](../architecture/architecture-migration-roadmap.md), M-7). Until then only `catalog` has snapshots.

## Status note (2026-12-10): export snapshots in place

The 2026-12-03 amendment is built (slice S2). `src/index.test.ts` in `contracts` and `renderer` snapshots the sorted names of every export of `src/index.ts`, type-only exports included, read with the TypeScript compiler. Any added, removed or renamed export fails `pnpm test` with a message pointing to this review. The first snapshot holds today's exports and no Phase 6 addition; the owner approves it, and every later one, by committing it.

## Status note (2026-12-12): Gate A review in slice S7, behaviour and text only

Reviewed in Phase 6 slice S7. No export, catalog prop or JSON Schema changed, and no snapshot file changed.

- **The `DraftEditor` send button** now follows the host's `describeAction`, the callback the `ApprovalCard` already used. The editor shows "Effect summary (written by the server)"; while no summary is available, or when the host answers `null` or fails, Send stays disabled and the editor says so. The web app returns `null` for an offer the server lists as blocked, so a refused draft can't be sent again from the editor.
- **The fallback notice** (`packages/catalog/src/fallback.ts`) no longer promises a retry, which covers interrupted runs only. It now says "You can ask the assistant again with a new message, or continue manually."
- The owner approves both by committing them.

## Status note (2026-12-15): `contracts` exports added in slice S9

Phase 6 slice S9 adds six exports to `contracts`, all on the list approved in the [ADR 0013 amendment](0013-actions-and-approvals.md#gate-a-approval): `LogQuery`, `LogEntry`, `LogResponse`, `ListAuditQuery`, `AuditEntry` and `ListAuditResponse`. Each is a schema with its inferred type. The export-name snapshot gains exactly these names; nothing is removed or renamed, and no existing union or enum gains a member. `catalog` and `renderer` are unchanged. The owner approves the snapshot by committing it, in a commit of its own.

## Status note (2026-12-17): `contracts` exports added in slice S10a

Phase 6 slice S10a adds three exports to `contracts`, on the list approved in the [ADR 0013 amendment](0013-actions-and-approvals.md#gate-a-approval) with the shape the owner decided on 2026-12-17 ([ADR 0013 status note](0013-actions-and-approvals.md#status-note-2026-12-17-slice-s10a-usage-read-side)): `UsageQuery`, `UsageRow` and `UsageResponse`, each a schema with its inferred type. The totals inside `UsageResponse` and the row cap are not exported. The export-name snapshot gains exactly these three names; nothing is removed or renamed, and no existing union or enum gains a member. `catalog` and `renderer` are unchanged. The owner approves the snapshot by committing it with its schemas.

## Status note (2026-12-18): `contracts` exports added in slice S10b

Phase 6 slice S10b adds five exports to `contracts`, on the list approved in the [ADR 0013 amendment](0013-actions-and-approvals.md#gate-a-approval) with the shapes the owner decided on 2026-12-18 ([ADR 0013 status note](0013-actions-and-approvals.md#status-note-2026-12-18-slice-s10b-members-and-roles)): `Member`, `ListMembersResponse`, `MemberParams`, `UpdateMemberRequest` and `MemberResponse`, each a strict schema with its inferred type. The cap of 500 members is not exported. The export-name snapshot gains exactly these five names; nothing is removed or renamed, and no existing union or enum gains a member. `catalog` and `renderer` are unchanged. The owner approves the snapshot by committing it with its schemas.

## Amendment (2026-12-24): Gate A GA-2, the error reason (UI milestone M9)

The owner approved GA-1, GA-2 and R-2 for M9 on 2026-12-24 (the M9 task). Only GA-2 is built. GA-1 (surface origin) and R-2 (fallback texts by reason) are held, because a later agent run can patch a view that CaseLens made, so neither label would stay true (M9 step 1, Q3; `_tasks/notes/m9-progress.md`). Nothing of GA-1 or R-2 is exported or changed.

GA-2, in `packages/contracts/src/errors.ts`:

| Export                                   | Shape                                     | Default | Compatibility                                                                                                                                   |
| ---------------------------------------- | ----------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `ErrorReason` (new, schema and type)     | `z.enum(['prices_not_set'])`              | none    | new name; the export snapshot gains exactly `ErrorReason`                                                                                       |
| `ErrorEnvelope.error.reason` (new field) | `ErrorReason.optional().catch(undefined)` | absent  | an unknown value, or one of the wrong type, is read as absent, so the code, message and issues still parse in a tab built before a later reason |

- **Who sets it.** Only `requireKnownCost` (`apps/api/src/features/runs/service.ts`), the one refusal of a run for a missing price, on run start, agent-card interaction and retry. Status `503`, code `service_unavailable`, the message and the order of checks are unchanged. A closing server, an unreachable database and a proxy's `503` carry no reason. The response adds no price, model name or setting.
- **What reads it.** The web, through `ApiError.reason`, only to choose words: run start and retry say "Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.", an agent card says "Not sent: …". Without the reason the M0 words stay. No message text is read.
- **Consumers of the new enum.** Searched every reader of `ErrorEnvelope`: the web `ApiError`, `role-change-outcome` (reads the message of a `409` only) and the API's `envelope`; none switches over `ErrorReason`, so no exhaustive handling needed changing.
- **Compatibility.** An older web reading a newer API: `ErrorEnvelope` is a stripping `z.object`, so `reason` is dropped and the M0 words show. A newer web reading an older API: no reason, the M0 words. An API rollback is therefore safe for GA-2.
- **Release rule for GA-1, when it is built (Q6).** Event payloads, the event envelope and `LogEntry` are strict; `SessionSnapshot` strips. Measured against today's schemas: a `surface.snapshot` with `origin` is rejected by an older web's live stream, which resyncs once and resumes after it (no loop), and by its log and replay, which reject the whole page holding it. An older API reading a stored `origin` drops the event from the log and replay, so the replay shows the earlier view, and its stream closes `invalid_event` until the browser resyncs past it after three reconnects. So: deploy the web that reads `origin` before or with the API that writes it, and do not roll the API back past the first stored `origin` without a fix that reads it. There is no deployed environment today ([CI guide](../ci-cd.md)), so this is a rule for the first release that carries GA-1.
- **Tests.** `packages/contracts/src/errors.test.ts` (new and old data both ways, an unknown reason), the export snapshot, `apps/api/src/platform/errors/index.test.ts`, `apps/api/src/testing/run-caps.int.test.ts` (reason on start, card and retry with nothing written, none for a closing server or a `403`), and the web tests of `ApiError`, the run controls and the agent card.

The owner approves the snapshot by committing it with this record.

## Amendment (2026-12-24): Gate A GA-1, the origin of a case view (UI milestone M9b)

The owner approved B78, GA-1 and R-2 on 2026-12-24 (the M9b task), after M9 held GA-1 (amendment above). B78 makes the labels hold: an agent patch on a CaseLens template is refused ([ADR 0010](0010-agent-integration.md), amendment of this date), so a template is only ever replaced whole and a patch never changes who made a view.

GA-1, in `packages/contracts/src/events.ts` and `sessions.ts`:

| Export                                      | Shape                                                                        | Default           | Compatibility                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------- |
| `SurfaceOrigin` (new, schema and type)      | `z.enum(['agent', 'template_model_off', 'template_view_failed', 'unknown'])` | none              | new name; the export snapshot gains exactly `SurfaceOrigin`                       |
| `SurfaceSnapshotPayload.origin` (new field) | `SurfaceOrigin.optional()`, in the strict payload                            | absent            | an event stored before it parses without it; an unknown value is refused (strict) |
| `SessionSnapshot.surfaceOrigin` (new field) | `SurfaceOrigin.nullable().optional()`                                        | absent: older API | `null`: there is no view; the snapshot schema strips, so an older web drops it    |

- **No other field.** The log and the replay carry the origin inside the `surface.snapshot` payload they already return, so `LogEntry` and `LogResponse` gain nothing.
- **Who sets it.** The server only: the agent's publish port passes `agent`, the fallback passes `template_model_off` or `template_view_failed`, and `publishSurface` takes it as an argument, never from its input. A snapshot stored without it is derived by one function, `deriveSurfaceOrigin` (`apps/api/src/features/events/surface-origin.ts`): a run with the model `none:model-calls-off` gives `template_model_off`; the last view of a run that failed `surface_invalid` gives `template_view_failed`; any other view of a run gives `agent`; no run gives `unknown`. The stream, the log, the session snapshot and the patch check all read through it. A stored origin is never replaced.
- **Consumers of the new enum.** Every reader handles all four values through a `Record<SurfaceOrigin, …>`: the web captions and run word (`apps/web/src/features/workspace/surface-origin.ts`), the timeline (`apps/web/src/features/audit/case-timeline.ts`) and the API's patch check. The renderer reads events through `ServerEvent` and needs no change.
- **Compatibility and release rule.** As measured in M9 (Q6, amendment above): payloads, the event envelope and `LogEntry` stay strict. Deploy the web that reads `origin` before or with the API that writes it, and do not roll the API back past the first stored `origin`. An older API seen by this web sends no `surfaceOrigin` and no `origin`: the web shows no caption and the word "Finished", never the agent's caption.
- **Catalog.** `FallbackOptions` gains a required `reason` (`model_off` | `view_failed`), the R-2 texts; no export name changes. Its one caller is the executor.
- **Tests.** `packages/contracts/src/surface-origin.test.ts` (each value in the payload, event, sequenced event and log entry; old data with the new schema; new data with the old schema), the export snapshot, `apps/api/src/features/events/surface-origin.test.ts`, `apps/api/src/testing/surface-origin.int.test.ts`, the web tests of the tracker, the run controls, the timeline and the replay, and the e2e kill-switch test.

The owner approves the snapshot by committing it with this record.

## Status note (2026-12-24): R-1 token classes and R-3 author labels (UI milestone M10)

**By the owner, through the M10 prompt (redesign plan R-1 and R-3).** The renderer changes how components look and names who wrote a passage. No export, prop, catalog schema, contract, prompt, tool or eval changes; the export snapshot and the catalog snapshots are untouched (Gate A not involved).

- **R-1.** Every colour, size, radius and focus class in `packages/renderer` is a design-token name the host defines in `apps/web/src/app/globals.css` (list in the renderer README). The renderer imports nothing from the web. Tones: `danger` → `bad`, `success` → `ok`, `info` and `neutral` → ink on pane. Only Text with tone `warning` gets the yellow `mark` background; a `warning` Badge or Card border uses `markline` with normal ink (Metric has no tone in the catalog). `tabular-nums` is gone (no tabular figures in Schibsted Grotesk). Buttons repeat the product's primary and outline styles. Enforced by `tests/repo/src/design-tokens.test.ts` (no raw palette class, hex, `dark:`, default size, radius, shadow or tabular figures in `apps/web/src` and `packages/renderer/src`).
- **R-3.** A visible label above the passage, tied to it as the name of a `group`, never a heading, only where the component type proves the author: Record (DataTable, Timeline; rows resolved by the server from a dataset), Policy with its clause key (the clause text of a resolved PolicyCitation), "Agent's reading, not policy" (its note), "Proposed by the agent" (ApprovalCard), "Drafted by the agent" (DraftEditor with `sendReply`). The draft label is withdrawn (kept in place, invisible, `aria-hidden`, no group) while the text in the box differs from the agent's, so it never names a person's words. Every other component, including Metric and KeyValueList whose values the model types, gets no label. The replay renders through the same renderer and shows the same labels. Tests: `packages/renderer/src/components/authorship.test.tsx`.
- **Limit.** The caption and column labels of a DataTable or Timeline are typed by the model; they name the data and sit inside the Record group. They are names, not values, and are counted as part of the passage.

## Amendment (2026-12-25): the Policy label without the clause key

The owner's review of the M10 screenshots: the Policy label repeated the clause key that the heading shows right below it. The label now reads "Policy"; the group is named by the label and the key in the heading together, so its accessible name still holds the key ("Policy LD-1"). If a later change shows a clause without that heading, the key returns to the label; today every resolved clause has it. Enforced by `packages/renderer/src/components/authorship.test.tsx`: the label's text is exactly "Policy", the key appears only in the heading, and the group's name includes the key.

## Amendment (2026-12-25): the development gallery is removed

The owner does not use it, so `src/app/dev/components` and its `.dev.tsx` page extension are gone; the browser checks of the catalog now run on case pages (`tests/e2e/src/appearance.spec.ts`, `journeys.spec.ts`), and the components no fake scenario shows are backlog B83, for M17 (Storybook).

## Status note (2026-12-25): margin, time scale, anchors and card order (UI milestone M12b)

**By the owner, through the M12b prompt (redesign plan R-3 wide and R-4).** The renderer changes how a view is laid out and how a person moves in it. No export, prop, catalog schema, contract, prompt, tool, API or stored view changes; the export snapshot and the catalog snapshots are untouched (Gate A not involved).

- **Margin (R-3, wide).** Where the renderer itself is at least 600 px wide (a container query on its root), an author label stands right-aligned in a 104 px margin, the line stands between label and text, and all text starts at one edge. Only passages at the top level of the view use the margin; in a card, a grid or a tab, and in a narrower view, the label stays above. CSS only: DOM order, names and groups are as M10 left them, and the replay gets the same. A box without a label (a card, a form) hangs into the margin by its border and padding, so its text meets the same edge.
- **Time scale (R-4).** Timeline shows an SVG strip with each entry at its true distance in time, numbered, with the first and last date, and under it one compact row per entry. Points that would cover each other are moved just far enough apart. The strip is left out, and only the rows show, with fewer than 3 or more than 24 entries, when a time is missing or is not an ISO date or date-time, when all times are equal, when the entries are not in order of time, or while pages of the dataset are still to be loaded. The strip is `aria-hidden`; the rows say the same. It has no colour, shape, promise line, late period or weekday count, because the data does not state one (GA-4 and GA-5 stay open).
- **Rows.** Up to 8 entries are all shown; with more, the first 3 and the last 3, a sentence that names the ones left out, and a button that opens them. A read-only view shows them all.
- **Anchors.** Each element that has no children gets `id="passage-<element id>"` and can take focus from script. Element ids are written by the model: the contract limits their characters and makes them unique in a view, but one may equal an id of the page, so an anchor is never the bare id. A `caselens:show-passage` DOM event on an anchor brings it into view and focuses it; a Tabs component on the way opens the right tab first. The web repeats the prefix and the event name, because neither is exported; a test that renders the real renderer holds the two together.
- **Tabs** keep hidden panels mounted, so a warning in one can be reached and a draft in one keeps its text.
- **Cards.** The server's effect comes first and largest, with "Effect, written by the server"; then the agent's title, "Agent's reason", the warning link and the buttons. If the view has a warning (a Text with tone `warning`, never decided from words), "1 warning in this view. Read it before you decide." stands directly above the buttons, wherever the agent placed the warning. Approve is named with its effect. A button that cannot be used stays focusable (`aria-disabled`) and says why.
- **Reply draft.** Where the renderer is narrower than 440 px, a reply draft and its buttons are closed behind "Read and edit the draft", so nobody sends an unread text; once opened or changed it stays open. A read-only view shows it open. Facts, policy, warnings and reasons are never folded.
- **Tables** show a pager only when there is more than one page.
- **Enforcement.** `passages.test.tsx`, `components/timeline.test.tsx`, `components/action.test.tsx`, `components/data.test.tsx`, `components/layout.test.tsx` in the renderer; `apps/web/src/features/workspace/passages.test.tsx`; `tests/e2e/src/decisions.workspace.spec.ts`.

## Status note (2026-12-26): kept drafts, unbroken numbers and the read-only view (UI milestone M12c)

**By the owner, through the M12c prompt, after accepting the design pilot (M12).** No export, prop, catalog schema, contract, prompt, API or stored view changes; Gate A is not involved.

- **A draft belongs to the person.** The host no longer mounts the view again after an answer. What a person typed in a reply draft or a form, the cursor and an opened draft stay while the view is changed only by the server. What a card says about its own request ("Sent for approval.") is forgotten when `describeAction` has a new identity, which means that the host has an answer (`components/use-sent.ts`). A new reply text from the agent replaces the draft, and on a phone it is closed again until it is read. All of it is in memory only.
- **Unsent changes** are marked on the draft's field with `data-unsent-reply`. The host reads the attribute; like the passage anchors it is not an export, and `apps/web/src/features/workspace/passages.test.tsx` holds the two together. The attribute has no value, so it carries no text.
- **Unbroken numbers.** A word with a hyphen and a digit, such as an order number or a date, stays on one line when it has at most 14 characters, punctuation included; up to 20 characters it does so where the renderer is at least 440 px wide. A longer one may break, so that it cannot make the page wider. It is a class on a `span` around the word (`components/unbroken.tsx`); the characters stay as they are.
- **Read-only host.** Where the host disables everything (the replay), a card shows no error for an effect nobody knows, and no control gives a reason of its own. The host says the one reason.
- **Enforcement.** `components/action.test.tsx`, `components/unbroken.test.tsx`; in the web `components/decisions.test.tsx`, `passages.test.tsx` and `case-log.test.tsx`; `tests/e2e/src/decisions.workspace.spec.ts`.

## Status note (2026-12-26): renderer formats and the fallback title (UI milestone M13, R-1)

**By the owner, through the M13 prompt.** The contract part of M13 (A-1, more preview rows for the agent) is **not built**: the check before it found no size limit on a lookup's result, so it waits for the owner (backlog B97). No export, prop, contract, catalog schema or snapshot changes here, and there is no Gate A approval to record.

- **Formats.** This replaces "Formatting is fixed to `en-US` and `UTC`" above for dates and amounts. A date is "20 Nov 2026"; a time is "13 Nov 2026, 08:10 UTC", 24-hour, always in UTC and always with the word; an amount is "6.00 USD", in integer arithmetic and without a thousands separator, as in the web. Plain numbers keep `en-US`. The exported `formatMoney` has the same signature and the new text.
- **A value that names no moment** (not ISO, or a day that does not exist, such as 30 February) shows as it is. `Date` alone would move it to another day. The time scale uses the same rule, so such a value draws no strip.
- **The same as the web.** The renderer imports nothing from the web and exports no date format. `apps/web/src/features/workspace/formats.test.tsx` draws shared examples with the renderer and compares them with the web's functions, around midnight, at the end of a year and in two process time zones. It is in the web because a test in `tests/` may not import source.
- **Words for codes** are put on by the API where rows are served (`apps/api/src/features/datasets/display-words.ts`), not by the renderer.
- **The fallback view** is titled "No analysis in this view" for both reasons, because CaseLens did make a view. The texts below the title stay.
- **Views stored earlier** show the new dates, amounts and words, because these are made when a view is drawn or its rows are served. Text that was stored in a view stays: an ISO date the agent wrote in a sentence, or the old title of a fallback.

## Amendment (2026-12-26): Gate A A-1, what a lookup shows the agent (UI milestone M13b)

The owner approved A-1 on 2026-12-26 in two messages, after the status note above held it, with limits on the preview and a separate limit for the customer's message. In `packages/contracts/src/runs.ts` and `events.ts`:

- **Changed value:** `READ_PREVIEW_MAX_ROWS` is 20, was 5. A stored preview of 5 rows still parses.
- **`ReadToolResult.previewPart`** (optional): `all`, `newest` or `first`. It is absent when none of these is true, for example when a clause between two others was left out.
- **`ReadToolResult.cutColumns`** (optional): the columns in which the preview holds a cut text, 1 to 20 names of 1 to 64 characters; absent when nothing was cut.
- **`ToolFinishedPayload.previewRows`** (optional): how many rows the agent received; absent in events stored before M13b.
- **`ToolFinishedPayload.cutColumns`** (optional): the same schema as in the result.
- **No new export, so no snapshot changes.** The snapshot of `contracts` holds export names only, so it doesn't show this change; `preview-fields.test.ts` pins the fields, and an old result and an old event without them.

The limits and the prompt rule are in the [ADR 0010 amendment](0010-agent-integration.md#amendment-2026-12-26-what-a-lookup-shows-the-agent-m13b-a-1), the release order in the [ADR 0011 status note](0011-sse-gateway.md#status-note-2026-12-26-what-the-agent-received-in-the-event-payload-m13b-a-1).

## Amendment (2026-12-26): Gate A, a card says why an action is not available (UI milestone M13c)

The owner approved on 2026-12-26: "`describeAction` of the exported `RendererHost` may also return `{ unavailable: string }`. Nothing else in `contracts`, `catalog` or `renderer` exports changes."

- **The change** in `packages/renderer/src/context.ts`: the result was `Promise<string | null>` and is `Promise<string | { readonly unavailable: string } | null>`. A host that returns only a string or `null` still compiles. No export name changes, so the snapshot, which holds names only, doesn't show this change.
- **A string** is the server's effect, as before. **`{ unavailable }`** is why the server would not take the action: the card shows it in the place of the effect, in the normal text colour, without "Effect, written by the server", and Approve or Send stays disabled. The button is tied to these words and has no second reason. **`null`** still means that nobody knows, and a failed read says "This could not be loaded."
- **The words are the host's.** The web makes them in one place, `apps/web/src/features/workspace/offer-refusal.ts`, for the card and for "Server check", so the two can't disagree.
- **A read-only host** (the replay) shows no refusal: what is true today says nothing about the moment that is replayed.
- **Reasons below the row.** In both cards every reason why a button can't be used stands below the whole row of buttons, once, still tied to its button. The one for "Request revision" is now "Change the draft first to request a revision.", because it no longer stands under that button.
- **Enforcement.** `components/action.test.tsx`; in the web `offer-refusal.test.ts` and `components/actions-panel.test.tsx`; `tests/e2e/src/decisions.workspace.spec.ts`, "a refund that was done is named on the card when it is proposed again". A refusal that enables Approve, and "done" swapped with "waiting", each turn a named test red.

## Amendment (2026-12-27): Gate A GA-4 and GA-5, the weekday count and the late period

The owner approved two additions to the catalogue through the GA-4 and GA-5 prompt, and confirms them by committing this record with them. "The catalog stays at 16" above ends here: it has 17 components.

- **GA-4, new component `WeekdayCount@1`:** `orderDatasetId` (a dataset id, required) and `questionedDates` (optional, at most 3, each `{ date, reason }` with an ISO date and 1 to 160 characters; each date once). Group `data`, no children, no events. The model can't send a promised or delivered date, a count, a title or the name of a weekday: the props are strict.
- **GA-5, `Timeline@1`:** the optional `orderDatasetId`. Nothing else changes, its description included.
- **Snapshots.** `weekday-count.v1.json` is new and `timeline.v1.json` only gains lines. No export of `contracts` or `renderer` changes. `Timeline` stays version 1, because an optional prop keeps `v`; the catalogue stays `2026.12`, because the server refuses every other version and stored views could no longer be patched.
- **The eval case** that spec 10.1 asks for is `packages/evals/src/late-delivery.test.ts`: without the component or the prop the catalogue refuses the view of HG-1001.
- **The server counts, the renderer doesn't.** The API counts when it reads the order ([ADR 0010](0010-agent-integration.md#amendment-2026-12-27-the-server-counts-the-days-of-a-delay-ga-4-ga-5)) and lists the weekdays. The renderer draws one box for each listed day. Where the list and the count differ, a date is invalid, the period is reversed or the order can't be loaded, `WeekdayCount` draws nothing and the rest of the view stays. Above 10 weekdays it is one sentence.
- **What the catalogue can't check, the server does,** at a publish and at a patch, in the same transaction (`apps/api/src/features/surfaces/order-references.ts`): the reference leads to a `getOrder` result of this session and organization (`not_the_order`), and a questioned date is one of the counted weekdays (`not_a_counted_weekday`). Both messages say what to correct.
- **Two new authors (R-3).** "CaseLens", with a dashed line, for what the server worked out; "The agent's question", dotted, for the reasons of questioned dates, which are the model's text. A questioned day has the marker colours, a dashed border and the word "Questioned", and never changes the count.
- **Time scale.** This replaces "It has no … promise line, late period or weekday count" in the note of 2026-12-25. With a reference, a line stands at the end of the promised UTC day. The late period, a thick line and "10 calendar days late", shows only when the server counted a delay and the delivered scan is on the day the order names. In every other case there is only the line; without a promised date the scale is as before. A list too short or too long for a scale (fewer than 3 or more than 24 entries) shows neither. The words for screen readers stand before the rows.
- **Stored views** draw as before: they have no reference, and nothing is added or counted again.
- **A tab opened before the release** shows "This part of the view can't be shown" in place of the weekday count and of the whole list of scans; the rest of the view works, and no request repeats. The text does not ask for a reload, and code that is already loaded can't be changed (backlog B111).
- **Enforcement.** `order-reference.test.ts` in the catalogue; `promise.test.tsx`, `weekday-count.test.tsx` and `order-views.test.tsx` in the renderer; `order-references.test.ts` and `order-references.int.test.ts` in the API; `tests/e2e/src/decisions.workspace.spec.ts`.

## Status note (2026-12-27): even weekday boxes, and a note that asks for a reload

**By the owner, after GA-4 and GA-5.** No export, prop, contract, catalog schema or snapshot changes; Gate A is not involved.

- **Boxes of one width.** The weekday boxes stand in a grid, and six fit on one row at 1440 px. The month is seen only in the first box and where it changes ("Mon 23 Nov", "Tue 24"). A screen reader gets the full date in every box ("Tue 24 November 2026"), and the seen date is hidden from it.
- **"Reload the page to try again."** follows the note of a part that can't be shown when this version of the page doesn't know the component, its version or one of its properties. Content that is invalid for another reason, a display error and too deep nesting keep their text, because a reload would not help. This replaces "The text does not ask for a reload" above for tabs opened from now on (backlog B111).
- **Enforcement.** `weekday-count.test.tsx`, `surface-renderer.test.tsx` and `order-views.test.tsx` in the renderer; `tests/e2e/src/decisions.workspace.spec.ts` "six weekdays fit on one row and ten keep one width".

## Amendment (2026-12-27): Gate A, the earlier refunds on an approval (UI milestone M14)

The owner approved one optional field through the M14 prompt, and confirms it by committing this record with it.

- **The change** in `packages/contracts/src/approvals.ts`: `ApprovalItem` gains the optional `earlierRefunds`, a `Money`. No export name changes, so the snapshot of names doesn't show it; no catalog schema, renderer export or migration changes.
- **What it holds.** For a refund: the other refunds on the same order that count toward the approver's limit, in the request's currency. Those are the refunds done, being carried out and waiting for approval; this request is not in it, and a real 0 is sent as 0. For any other action it is absent.
- **One rule, one query.** `committedRefunds` in `apps/api/src/features/actions/repository.ts` serves the limit check and the list, so the page can't show another sum than the server decides with. It filters by organization.
- **The words** say "already refunded or requested", because the sum is not only of refunds that are done.
- **Enforcement.** `approvals.test.ts` in `contracts`; `approvals.int.test.ts` "the earlier refunds on the order of a request (M14)". Without the organization filter the suite turns red.
- **Not approved, not built:** a card that shows neither Approve nor Reject for an action that was already requested. The renderer learns of it only through `describeAction`, whose result would need one more member (backlog B105).

## Amendment (2026-12-27): a card that is not available has no buttons

The owner did not approve the extra member and decided instead: "When describeAction returns { unavailable }, the action card shows the reason and neither Approve nor Reject, for every reason", a request waiting for approval included. This replaces, for `ApprovalCard` only, "Approve or Send stays disabled" in the [M13c amendment](#amendment-2026-12-26-gate-a-a-card-says-why-an-action-is-not-available-ui-milestone-m13c), and it settles the last point of the amendment above. No export, contract, catalog snapshot or migration changes.

- **Nothing is lost.** Without a waiting request the server answers a reject with `409` and stores nothing. With one, its requester rejects it with "Reject this request" in the Record pane, which sends the same request as the card did.
- **The link to the first warning goes with the buttons,** because it says "before you decide". The warning itself stays in the view.
- **Focus.** If a button goes while it has the focus, the reason takes it. If the buttons went while the approve dialog was open, Cancel leads to the card. A reject dialog that is open stays open with its text.
- **Unchanged:** while the effect is loading, unknown (`null`) or could not be read, the buttons are drawn as before. A `DraftEditor` keeps its text and "Request revision", and only Send is disabled. The replay shows every button, disabled. The buttons come back when the server would take the action again.
- **Not settled:** Reject on a card that is available can't be stored either, because nobody requested its action (backlog B113).
- **Enforcement.** `components/action.test.tsx`; in the web `components/actions-panel.test.tsx` and `components/decisions.test.tsx`; `tests/e2e/src/decisions.workspace.spec.ts`, "a refund that was done is named on the card when it is proposed again".

## Amendment (2026-12-27): Gate A, the person's own name (UI milestone M15)

The owner approved one optional field through the M15 prompt, and confirms it by committing this record with it. It closes backlog B85.

- **The change** in `packages/contracts/src/platform.ts`: `MeResponse` gains the optional `name`, a string of 1 to 200 characters. No export name changes, so the snapshot of names doesn't show it; no catalog schema, renderer export or migration changes.
- **What it holds.** The name of the account behind the request's own session, which `GET /me` already resolved; there is no new query and no way to ask for another person. It is trimmed and cut to 200 characters like every member name (`platform/member-name`), and left out when it is blank.
- **Never logged.** The name stays on `request.authSession` and in the response body, and neither is written to a log.
- **Release rule:** [ADR 0011 status note](0011-sse-gateway.md#status-note-2026-12-27-the-persons-own-name-on-me-m15).
- **Enforcement.** `platform.test.ts` in `contracts`; `app.test.ts` and `platform.int.test.ts` in the API (every role, a blank and a very long name, nothing personal in the logs); `account-menu.test.tsx` in the web.
- **Not approved, not built:** names of assignees in the case list (backlog B117).

## Amendment (2027-01-01): loading and waiting in the renderer (U4)

Approved by the owner. Exports, props, catalog schemas and the `RendererHost` interface are unchanged, so Gate A is not touched.

- **No claim before the answer.** After a click on a card, a form or a filter bar, its buttons are locked and it says "Nothing is done until the result is shown." This replaces "Sent for approval.", "Revision requested from the agent.", "Your answers were sent to the agent." and "Wait for the answer.", also where the notes above quote them.
- **No busy look on a command.** `dispatch` returns nothing, and a new `describeAction` only says that there is an answer. So the renderer cannot tell a dialog that is still open in the host from a request that runs. A card is locked and calm the whole time, without a spinner. Only a read that the component itself awaits, the next page of a table and more events of a timeline, shows "Loading…", a spinner and `aria-busy`.
- **Honest words on a draft.** A reply has "Send reply…", and the host must confirm it before it sends ([ADR 0009](0009-frontend-stack.md), amendment of the same day). A note has "Add note" and runs at once.
- **Room while loading.** Clause, weekdays, table, timeline, metric and effect keep room with still or slowly fading bars. The styling contract gains three names that the host defines: `animate-skeleton`, `seen-after-a-moment` and `animate-spin`, both animations only behind `motion-safe:`.
- **Limit.** The renderer cannot know how many rows come. A timeline with two entries is lower than the room kept for it, so the view then moves up once.
- **Enforcement.** `packages/renderer/src/components/loading.test.tsx`, `action.test.tsx` and `input.test.tsx`; `tests/repo/src/motion-safe.test.ts`.

## Amendment (2027-01-02): Gate A, a refusal because of other runs, counts of runs, and the words of DraftEditor

Approved by the owner (backlog B122, B148, B153). Everything only adds, except one description.

- **`ErrorReason`** gains `other_runs_active`. An older web reads it as no reason and then shows the words of a rate limit.
- **`UsageRow` and the totals of `UsageResponse`** gain the optional counts `runsWithoutCost` and `testRuns`. Both objects are strict, so the web that accepts the fields goes out before or with the API that sends them.
- **The description of `DraftEditor`**, which the model reads, is now: "A reply or note draft. The text shown is action.args.body, so what the user sends or adds is what they read. Edits go back to you as a revision. A reply is sent to the server only after the user confirms it. A note is added at once when the user chooses to add it. Neither waits for an approval; the server still checks both." Before, it ended "sending goes to the server for approval", which was true of no draft. Props, the version of the component and the catalog version stay; one line of its snapshot changes.
- **Marks for the host, not exports.** A changed note has the attribute `data-unsent-note`, like `data-unsent-reply`. A changed form has `data-unsent-form`, which holds the answers as they would be sent, so that the host can tell them from those a request carries. The mark stays after Submit, because the host may still ask the person. A filter bar has none. Exports and props of the renderer are unchanged.
- **Enforcement.** `errors.test.ts` and `usage.test.ts` in `contracts`; the catalog snapshot; `action.test.tsx` and `input.test.tsx` in the renderer; `passages.test.tsx` in the web, which holds the marks and their reader together.
