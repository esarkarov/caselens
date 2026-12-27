# Web feature: audit

The log and replay of one case, and the organization's audit log ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md#amendment-2026-12-15-slice-s9-built-the-log-audit-and-replay-screens-and-journey-5)). Both only read; the server decides who may.

- `queries.ts` — the session log, the audit entries of one case (all of them, up to 2,000) and the organization's list, 25 at a time.
- `case-timeline.ts` — merges the log with the audit entries it does not carry into ordered steps: who acted, when and what was done, in the server's words. The agent's own text is kept apart as a quotation; card titles and tool summaries are not shown. A cancelled run names the person its audit row records, or the system for a row without an actor; it says only "A person" when no row of the cancel was read, or when the row carries the request id of the run's start or retry, which marks a row written before slice S10a under the person who started the run.
- `surface-at.ts` — the case view as it stood at a step, rebuilt from its last full version. If a change is missing or does not fit, it says so instead of guessing.
- `audit-words.ts` — plain words for audit types, reasons and details, including the role-change refusals and sign-ins of P7-S5. A type without words is shown as "Entry of another kind" with its stored name, and the organization's filter offers every type with words.
- `components/case-log.tsx` — the steps, the replay controls and the audit table of a case, at `/cases/[caseId]/log`. `replayed-view.tsx` shows the view of a step with its controls disabled; nothing is sent.
- `components/organization-audit.tsx` — the list at `/audit`, with its filters. An admin sees no details and no links to cases. Another role is told that the page is not for it, from the server's `403`.
- `fake-case.ts` — the test double for the server.
- Times (M0): `components/timestamp.tsx` shows "14 Dec 2026, 09:00 UTC" (`shared/lib/utc-time.ts`), without seconds. The filters' "From (UTC)" and "Before (UTC)" values are read as UTC. The tables scroll inside `shared/ui/scroll-region.tsx`.
- Times (M9, replaces the M0 line above for audit rows): the audit table and the case log show seconds, "14 Dec 2026, 09:00:20 UTC", through `formatUtcDateTime(at, { seconds: true })`. Other screens keep times without seconds.
- Who made a view (M9b): `surface-at.ts` returns the origin of the snapshot a step's view is rebuilt from (absent is `unknown`); `replayed-view.tsx` shows the workspace's caption with "It is read-only here." The timeline names a snapshot by its origin alone: the agent's "Published the case view", the system's template steps, and "Stored the case view, revision N, without a record of who made it" when the origin is unknown. It no longer guesses from a `run.error` that follows.
- M10: classes are design tokens; the table uses `shared/ui/table.ts`; the time and the two case links keep to one line each. The replay shows the renderer's author labels, as the live view does.
- M11: the case log is `main#content` in the shell's page frame; the breadcrumb "Cases / HG-1001" replaces "All cases", with the reference leading back to the case, and "Investigation" stays. The title becomes "Log and replay: HG-1001 · CaseLens" once the case has loaded.
- M12a: a note names its author as the case page does (`authorsBySeq` from the workspace): "Agent", "CaseLens" with the caption "Written by CaseLens:", or "A note was written" with "The log does not say who wrote this:". A refund's amount goes through `shared/lib/money.ts`; its text is unchanged.
- M12c: above a replayed view stands "This is a replay. Nothing can be sent from here.", which also describes its group. The cards in it show no error and no reasons of their own.
- B113: a card replaced by a rejection is the step "Rejected the proposal: …" of the person, proved by the `action.declined` row or the stored action. The replay shows the original proposal before it and the workspace's rejected card from then on.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
