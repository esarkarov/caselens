# @caselens/e2e

Playwright smoke tests (Chromium only) that drive the **running** web and API. They never import application source (enforced by `tests-no-source-imports` in `pnpm check:boundaries`).

- `playwright.config.ts` starts both dev servers (`@caselens/api` on :4000, `@caselens/web` on :3000) and reuses already-running servers locally (not in CI).
- `src/smoke.spec.ts`: placeholder page renders; `/api/v1/healthz` answers through the web origin (Next.js rewrite) with the propagated `x-request-id`; axe finds no accessibility violations on the placeholder page.

```sh
pnpm e2e:install-browsers   # once per machine / CI runner: downloads Chromium
pnpm test:e2e
```
