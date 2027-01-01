# Web feature: usage

The usage screen at `/usage`, linked for every role: runs, tokens and estimated cost per person and UTC day, read from `GET /api/v1/usage` ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). It only reads; the server decides whose runs a reader sees.

- `schemas/day-range.ts` — the days the person chooses, both included. It refuses an empty, reversed or longer than 92-day range before asking, and gives the query the API takes, whose `to` is the day after the last included day.
- `utils/usage-range.ts` — the last seven UTC days to start with, and the days of a query. `utils/utc-day.ts` counts in UTC days.
- `api/usage.ts` — the usage query and its key, one per range.
- `components/usage-report.tsx` — the starting days come from the browser's clock only after hydration (`useSyncExternalStore` with no day on the server), so the server's HTML and the first browser render are the same on either side of UTC midnight and say only "Loading usage…". Then the scope ("Your usage" for `tier1` and `tier2`, "Organization usage" for `manager` and `admin`), the days form, a status region and a table of the server's rows with its totals. A `null` cost reads "Not complete: 2 of 14 runs have no recorded cost", and a sentence below the summary says how many runs were test runs, unless all were. An answer without `runsWithoutCost` keeps "Not complete" and a sentence that the number is not known. A `403` says that usage is not available for the role, a `400` gives the server's reason, other failures the shared request problem; none of them shows a table.
- `components/usage-range-form.tsx` — the two UTC days. A wrong day is marked and takes the focus when the form is sent.
- M0: day cells and the status sentence write a day as "15 Dec 2026" (`formatUtcDate` in `shared/utils/utc-time.ts`); the form keeps the browser's date fields.
- M10: the table scrolls sideways inside a `ScrollRegion` named "Usage per person and UTC day", like the other tables, so the page does not at 320 px; classes are design tokens.
- `utils/usage-cost.ts` (M16) — a cost as "0.86 USD", "less than 0.01 USD" for a smaller one and "0.00 USD" for a real zero; the longer words of the summary (`summaryCost`), the short ones of a row such as "0.00 USD (test)" (`rowCost`) and the sentence about test runs; the sums of each day, added as integers; the scale of the chart. The model prices are always in US dollars ([ADR 0014 amendment](../../../../../docs/adr/0014-phase-7-security-observability.md#amendment-2026-12-27-model-prices-are-in-us-dollars-b121)), so the API sends no currency.
- `components/cost-chart.tsx` (M16) — the cost of each day as our own SVG, with no inline style. No chart for under two days of data or no cost. "?" marks a day with a run that has no recorded cost.
- `components/usage-rows.tsx` (M16) — the table, or a list below 760 px, with a "Day total" where a day has several people, so the chart's numbers are all there.
- `components/usage-skeleton.tsx` (U2) — the shape of the numbers, the chart and the table, and of the days form before the browser knows today. When the same days cannot be read again, their numbers stay with a warning.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
