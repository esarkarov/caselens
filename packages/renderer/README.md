# @caselens/renderer

Deterministic browser rendering of validated surfaces. The model never emits React or HTML. This package maps catalog data to React components ([ADR 0008](../../docs/adr/0008-generative-ui-runtime.md)).

- **May import:** `@caselens/catalog`, `@caselens/contracts`, `react` (peer), `radix-ui` (Tabs only). It never fetches, has no app routes and no server code (`workspace-graph:packages/renderer`, `renderer-browser-only`).
- **Public entry:** `src/index.ts` only.

## Exports

- `createSurfaceStore(initial?)` is a store that lives outside React:
  - `get` and `subscribe`;
  - `replace(surface)` and `apply(patch)` parse the envelope (`SurfaceValidationError`) and apply patches with the catalog reducer. `RevMismatchError` and `PatchError` reach the caller and are re-exported here;
  - `setState(pointer, value)` writes local state without changing `rev`.
- `SurfaceRenderer({ store, host, registry? })` renders the surface:
  - a memoized node per element with its own subscription and error boundary;
  - client-side props re-validation;
  - `visibleWhen`;
  - the depth limit;
  - a skeleton for referenced-but-missing children;
  - `Unsupported` for unknown `type@v`, bad props, render errors and excessive depth, reported through `host.onUnsupported`. It asks for a reload only for an unknown `type@v` or an unknown prop, which a newer page may know.
- `RendererHost` is supplied by the app and must be stable (memoize it):
  - `dispatch(interaction)` receives `data`, `agent` and `action` events only;
  - `loadDatasetPage(datasetId, cursor, limit)`;
  - `resolvePolicyClause(clauseId)`;
  - `describeAction(action)` returns the server-written effect summary, `{ unavailable }` with the words why the server would not take the action, or `null` when nobody knows;
  - `allowedLinkHosts`;
  - `onUnsupported(report)`.
- `catalogRegistry` (all 17 v1 components), `register` and `createRegistry` (keyed `type@version`).
- `createSessionSequencer({ store })` applies a session's events to the store and a small run state, in order and exactly once, from an `EventSourceLike` the host creates and closes ([ADR 0012](../../docs/adr/0012-browser-session-stream.md)). It reports gaps, invalid events and patches that don't fit as a `SequencerProblem`; `reset(snapshot)` starts again from the server's state.
- `safeHref` and `formatMoney`.

## Components

Stack, Grid, Card, Tabs (Radix), Heading, Text, Badge, KeyValueList, PolicyCitation, DataTable, Timeline, Metric, Form, FilterBar, ApprovalCard, DraftEditor and WeekdayCount.

- Data components load pages through the host and show their own loading, error and empty states. Sorting is local, and paging emits a `data` event.
- Metric shows the dataset's server-side row count.
- Form and FilterBar write to `surface.state` at `statePath` and emit `submit`/`apply`.
- ApprovalCard and DraftEditor only emit events. ApprovalCard and DraftEditor stay disabled without a server summary, which both show. DraftEditor sends only unedited text; edits go back to the agent as `revise`.

Model text is only ever a React text child. Classes come from enumerated tokens. Tailwind sees these files through `@source` in `apps/web/src/app/globals.css`. Formatting uses `en-US` and `UTC`. Since M13 that holds for plain numbers and sorting only: dates and amounts are written as below.

## Styling contract (M10, ADR 0008 R-1)

The renderer imports nothing from the web. It uses only these token names, which the host defines in `@theme` (`apps/web/src/app/globals.css`):

- **Colours** (`bg-`, `text-`, `border-`, `outline-`, `accent-`): `ground`, `sheet`, `pane`, `raise`, `ink`, `ink2`, `muted`, `line`, `field`, `accent`, `accenth`, `onacc`, `focus`, `mark`, `markink`, `markline`, `bad`, `ok`.
- **Type roles** (`text-`): `view-heading`, `passage-heading`, `case-title`, `body`, `label`, `detail`.
- **Radius:** `rounded-control`. Badges keep `rounded-full`.
- **Fonts:** `font-mono` for ids; no tabular figures.
- **Loading (U4):** `animate-skeleton` and `animate-spin`, only behind `motion-safe:`, and the utility `seen-after-a-moment`, which hides a skeleton for its first 250 ms.

Tones: `danger` → `bad`, `success` → `ok`, `info` and `neutral` → ink on pane. Only Text with tone `warning` gets `bg-mark text-markink`; a `warning` Badge or Card uses a `markline` border with normal ink. Buttons repeat the product's primary and outline styles (`components/styles.ts`). With `forced-colors`, the active tab is underlined.

## Author labels (M10, ADR 0008 R-3)

`components/authorship.tsx` (internal): a visible label above the passage that names its `group`, never a heading. Record (DataTable, Timeline), Policy (a resolved PolicyCitation's clause; the key shows in the heading below and completes the group's name), "Agent's reading, not policy" (its note), "Proposed by the agent" (ApprovalCard), "Drafted by the agent" (DraftEditor with `sendReply`, withdrawn while a person's edit is in the box), "CaseLens" and "The agent's question" (WeekdayCount: the server's count, and the reasons of questioned dates). No other component is labelled.

## The case view (M12b, ADR 0008)

- **Margin.** Where the renderer's root is at least 600 px wide (`@container/surface`), the author label of a top-level passage stands in a 104 px margin and all text starts at one edge. Inside a card, a grid or a tab, and in a narrower view, the label stays above. CSS only.
- **Anchors** (`passages.ts`, internal). An element without children is wrapped in `id="passage-<element id>"`, focusable from script. A `caselens:show-passage` event on it opens the tab it is in, brings it into view and focuses it. The host may set `--passage-offset`, the height of what sticks to the top (default `1rem`). The web repeats the prefix and the event name; its `passages.test.tsx` holds the two together.
- **Timeline** (`components/time-scale.tsx`). A numbered strip at true distances, then one row per entry. No strip with fewer than 3 or more than 24 entries, a missing or invalid time, equal times or entries out of order. More than 8 entries: the first 3 and last 3 with a button for the rest.
- **Promise and late period** (GA-5, `components/time-scale.tsx`). With `orderDatasetId`, a line stands at the end of the promised UTC day. The late period shows only when the order's row holds the server's count and every "Delivered" scan is on the day the order names. Labels stand in rows of their own above and below the points.
- **WeekdayCount** (GA-4, `components/weekday-count.tsx`). One box for each weekday the server listed, all of one width, with the month only where it changes and the full date for screen readers; a sentence above 10 or at 0, and nothing when the row is old, invalid or doesn't agree with itself. No code here counts days; `components/order-record.ts` reads the row for both.
- **Cards.** The server's effect, the agent's title and reason, the link to the first warning, the buttons. A button that cannot be used keeps the focus (`aria-disabled`); its reason stands below the whole row of buttons and is tied to it. When `describeAction` returns `{ unavailable }`, those words take the place of the effect. An `ApprovalCard` then draws neither Approve nor Reject, nor the link to the warning; if one of them had the focus, the words take it. A `DraftEditor` keeps its text and "Request revision", and Send is disabled with no second reason. A read-only host still shows every button, disabled. Below 440 px a reply draft is closed behind "Read and edit the draft" until it is opened; it stays open in a read-only host.
- **A read-only host (M12c)** disables everything around the view (`fieldset disabled`). There an unknown effect is not shown as an error and no control gives a reason; the host says the one reason.
- **State of a card (M12c).** Typed text lives in the component, so the host must not mount the view again to show an answer. A new identity of `describeAction` tells the cards that there is an answer: they forget what they said about their own request (`components/use-sent.ts`) and load the effect again. A changed reply draft has the attribute `data-unsent-reply`, a changed note `data-unsent-note`, and a changed form `data-unsent-form` with its answers as JSON, which the web reads. The form keeps its mark after Submit, until the view has other values.
- **After a command (U4).** The buttons of the card, form or filter bar are locked and the words are "Nothing is done until the result is shown.", until `describeAction` has a new identity. There is no spinner: the host may still be asking the person. The host has to confirm a `sendReply` before it sends, because the card says "Nothing is sent before you confirm it."
- **Loading (U4).** `components/skeleton.tsx` keeps room in the shape of what comes. `components/loading-button.tsx` is for a read that the component itself awaits.
- **Unbroken numbers (M12c, `components/unbroken.tsx`).** Pass a text from a view, a dataset or the server through `unbroken()`: a short word with a hyphen and a digit stays on one line, with the same characters.
- **Tabs** keep hidden panels mounted. **DataTable** shows a pager only for more than one page. **KeyValueList** puts key and value on one line where they fit.
- **Formats (M13, `format.ts`).** "20 Nov 2026", "13 Nov 2026, 08:10 UTC" and "6.00 USD", as in the web; `apps/web/src/features/workspace/testing/formats.test.tsx` holds the two together. A value that is not an ISO date or time of a real day shows as it is.

## Tests

Vitest + React Testing Library + jsdom (`pnpm --filter @caselens/renderer test`):

- the store and the sequencer;
- `safeHref` and money formatting;
- fallbacks with siblings intact;
- escaping (markup, `javascript:`, long, RTL and zero-width text);
- event routing and the `Interaction` shape;
- render counts per patch;
- server rendering and hydration;
- one focused test per component.

Every component test runs `axe-core` for structural rules. jsdom can't evaluate contrast or layout, so `color-contrast` is disabled there. The token pairs are checked by `apps/web/src/app/globals.test.ts`, and the Playwright axe runs on case pages in both themes (`tests/e2e/src/appearance.spec.ts`) cover the components the fake scenarios show. Every component has stories, which `pnpm test:stories` checks in both themes.
