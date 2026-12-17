# @caselens/e2e

Playwright tests (Chromium only) that drive the **running** web and API. They never import application source (enforced by `tests-no-source-imports` in `pnpm check:boundaries`).

- Three projects. `chromium` (smoke and gallery) uses the dev servers (`@caselens/api` on :4000, `@caselens/web` on :3000) and reuses running ones locally (not in CI). **An API already listening on :4000 is used as it is.**
- `runs` (`src/runs.spec.ts`) never reuses a server. It builds the web app and serves it with `next start` on :3100, behind a harness (`src/harness/server.ts`) that resets the `caselens_e2e` database, runs the built API on :4100 and proxies it on :4101, where a test can hold, cut and inspect event streams or restart the API. Tests run one after another, one seeded case each; shared values are in `src/runs-setup.ts`. It needs PostgreSQL and `.env`.
- `journeys` (`src/journeys.spec.ts`) runs after `runs` on the same harness. Before each journey it calls the harness `reset` control, which restarts the API with that journey's fake scenarios on a freshly reset database. The harness refuses to reset a database whose name does not end in `_e2e` or whose host is not this machine, and the reset script checks the name again on the connection that drops the tables. Journeys 1 (refund and an edited reply, tier 1), 2 (a tier 1 refund above the limit, approved by tier 2 with the keyboard only, or rejected by a manager), 3 (escalation, tier 2), 4 (missing-facts form and a note, manager) and 5 (the replay of a closed case by a manager, refused to an admin and to a tier 1 agent without the case) sign in through the form and check the screen, the action records and the audit entries, read through the API with the signed-in person's cookie. Two usage tests run the agent once as tier 1 and once as tier 2, then compare the usage screen of a tier 1 agent (their own row only) and of a manager (both rows) cell by cell with `GET /api/v1/usage`, read the same way. The tests of journey 5 carry the tag `@closed-case-history`, which makes the reset write the past of the closed case `HG-1006`. To repeat them, use `--workers=1`, because parallel copies share one API.
- `src/runs.spec.ts`: a streamed run to completion; headers and no buffering or compression through `next start`, with cancel; a forced disconnect that resumes with no event lost or repeated; a `204` that `EventSource` obeys; a silent stream held for 35 s; retry after the API is killed.
- `src/gallery.spec.ts` (needs `next dev`): `/dev/components` renders from stubs with no `/api` requests, axe reports no serious or critical violations, a renderer-only Tailwind class is applied, and ApprovalCard approval and a DraftEditor revision work with the keyboard only.
- `src/harness.spec.ts`: the harness refuses to reset anything but an e2e database on this machine.
- `src/smoke.spec.ts`: placeholder page renders; `/api/v1/healthz` answers through the web origin (Next.js rewrite) with the propagated `x-request-id`; axe finds no accessibility violations on the placeholder page.

```sh
pnpm e2e:install-browsers   # once per machine / CI runner: downloads Chromium
pnpm test:e2e
```
