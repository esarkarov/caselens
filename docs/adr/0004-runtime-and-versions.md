# ADR 0004 — Runtime and dependency versions

- Status: Accepted (Phase 1, 2026-11-29)

## Context

Policy: the latest stable, mutually compatible versions, pinned exactly, no prereleases. [Spike A](../spikes/a-dependency-compatibility.md) records the evidence for every package.

## Decision

- **Node.js 26 LTS:** `.node-version` = `26.13.1`; `engines.node` = `>=26.13.0 <27`.
- **pnpm 12.23.0** via `packageManager`. Node 25+ no longer ships Corepack, so no global setup is needed beyond any pnpm ≥ 9.7: pnpm switches itself to the pinned version. Alternatively, install Corepack (`npm i -g corepack`) or the exact pnpm. CI uses `pnpm/action-setup`, which reads `packageManager`.
- **Workspace settings in `pnpm-workspace.yaml`:**
  - `saveExact: true` and `engineStrict: true`. pnpm 12 ignores these in `.npmrc`.
  - `allowBuilds: { esbuild: true }`.
  - `permissions: { ai: { skills: false } }`.
  - pnpm's default `minimumReleaseAge` supply-chain gate stays enabled.
- **All dependencies are pinned exactly** (asserted by a test in `tests/repo`).
- **Deviations from `latest`:**
  1. **TypeScript 6.0.3**, not 7.0.2: `typescript-eslint@8.74.0` supports only `typescript <6.1.0`. Smallest adjustment: pin the previous major of TypeScript and keep typed linting.
  2. **`ai` 7.0.183**, not 7.0.184: 7.0.184 was younger than pnpm's minimum release age. We kept the gate rather than adding an exclusion.
  3. **`postgres:18-alpine`** (18.7), not 19: 19.0 was released 10 days before this decision and has no point release yet. Revisit at 19.1.
  4. **No `eslint-config-next`:** its bundled plugins (`eslint-plugin-react`, `-import`, `-jsx-a11y`) don't support ESLint 10. We use `@next/eslint-plugin-next` (`recommended` + `core-web-vitals`) and `eslint-plugin-react-hooks` directly. Accessibility is covered by axe in e2e instead of jsx-a11y.
- **Not installed in Phase 1:** `@vitejs/plugin-react` (not needed by Vitest 5), OpenTelemetry (deferred), `server-only` (no server-only module yet), and Better Auth (spike only).

## Consequences

- Revisit the TypeScript pin when typescript-eslint publishes TypeScript 7 support.
- Upgrades go through `pnpm up --latest` followed by `pnpm peers check` and the full verify sequence. The exact-pin test fails on any `^`/`~`.
