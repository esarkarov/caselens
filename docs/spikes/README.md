# Technical spikes (Phase 1)

| Spike                               | Note                                                           | Kept proof                            |
| ----------------------------------- | -------------------------------------------------------------- | ------------------------------------- |
| A — Dependency compatibility        | [a-dependency-compatibility.md](a-dependency-compatibility.md) | —                                     |
| B — AI SDK v7                       | [b-ai-sdk.md](b-ai-sdk.md)                                     | `b-ai-sdk/ai-sdk-feasibility.test.ts` |
| C — Better Auth in Fastify          | [c-better-auth.md](c-better-auth.md)                           | `c-better-auth/*`                     |
| D — SSE through same-origin routing | [d-sse-same-origin.md](d-sse-same-origin.md)                   | `d-sse-same-origin/*`                 |
| E — Boundary tooling                | [e-boundaries.md](e-boundaries.md)                             | `e-boundaries/*`                      |

The kept files are **reference proofs, not product code**.

- They live outside every workspace package.
- They are excluded from ESLint (`docs/spikes/**`), from `pnpm check:boundaries` (which scans only `apps/`, `packages/` and `tests/`), from TypeScript projects and from Turborepo tasks.
- The Spike D files are dependency-free and run as-is; the probe borrows Playwright from `tests/e2e`.
- The Spike B and C proofs need dependencies that aren't declared in this folder. Each note's **Method** section explains how they were executed: in a scratch project, or temporarily inside the package that owns the dependency.
