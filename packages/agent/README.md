# @caselens/agent

Agent orchestration behind the `AgentRunner` port. The only package allowed to import the AI SDK (`ai`, `@ai-sdk/*`). Case data reaches it only through ports injected by `apps/api`.

- **May import:** `@caselens/catalog`, `@caselens/contracts`, `ai`, `@ai-sdk/*`, `zod`. Never `@caselens/db` or `fastify`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Planned contents:** AgentRunner, prompts, phases, read-only tools, repair loop, deterministic fake runner (Phase 4). See docs/spikes/b-ai-sdk.md.
