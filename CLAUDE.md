# CaseLens

An agentic case-resolution workspace: the agent investigates and proposes, a human approves, the server executes. A pnpm and Turborepo monorepo: `apps/web` (Next.js), `apps/api` (Fastify) and `packages/*`.

## Starting a session

- Open the repository root. Settings, permissions and hooks load only from the folder Claude Code was started in. If your working directory is not the root, say so before doing anything else ([environment guide](docs/claude-code/README.md#start-at-the-repository-root)).
- No git status snapshot is provided. Run `git status` when a task starts.

## Working agreement

- The owner runs every git command that writes, `fetch` included. End a task with a commit plan (`commit-plan` skill): Conventional Commits with a header of at most 72 characters, `git add` with explicit paths in double quotes (Windows cmd), never `.` or `-A`, and the expected `git diff --cached --stat`. Git hooks are active: every message must pass commitlint and staged files ESLint and Prettier.
- Never print, log or write a secret value. Don't read `.env*` files; `.env.example` is the reference.
- Report only what you verified. List the rest under "Not proven locally".
- Write no unnecessary comments.
- A guard or permission that blocks you is a decision. Don't rephrase a command to get around it; report it.

## Authority and supersession

When two of these disagree, the higher one wins. Say that they disagree.

1. Decisions the owner recorded in this repository: the `CLAUDE.md` files and accepted ADRs with their dated amendments. Binding until superseded. Something said in a session applies to that session only, until it is recorded.
2. Rules a tool enforces. Change one only with an owner-approved ADR or amendment, in the same change as the enforcement.
3. Product, security and domain requirements: the PRD, the threat model, tenant isolation, model output as untrusted data. Never violate one silently.
4. Current code: evidence, not proof.
5. Prose in ADRs and guides: reasoning that can be out of date.
6. General practice, checked against current official documentation. Never adopt something only because it is fashionable.

If you think a recorded decision is wrong, explain the conflict and its cost, propose a change and stop. Don't deviate. Once approved, supersede it with a new ADR or a dated amendment (`record-decision` skill) and change the enforcing rule and its tests in the same change. Never rewrite accepted ADR text.

## Verification

CI order: `pnpm format:check`, `lint`, `typecheck`, `test`, `check:boundaries`, `db:migrate`, `test:integration`, `build`; then `test:e2e`. Use the `verify-change` skill before you say a change works.

## Dependencies

- Add by name: `pnpm add <name>`. Don't name a version: for a release younger than 24 hours pnpm silently writes `minimumReleaseAgeExclude`. `pnpm-workspace.yaml` never gains a `minimumReleaseAge*` key. ADR 0009 allows an already-older version; naming any version asks the owner each time.
- Versions are exact and the same in every manifest. See the `add-dependency` skill.

## Architecture

`pnpm check:boundaries` is the judge. Don't weaken a rule to make code pass.

- Workspace edges and vendor isolation follow [ADR 0002](docs/adr/0002-package-boundaries.md): the AI SDK only in `packages/agent`, Drizzle only in `packages/db`, Better Auth only in `apps/api/src/platform/auth`, and `contracts` depends on Zod only.
- Environment variables are read only in `apps/api/src/platform/config` and the tooling files ESLint lists. Scripts are not an exception.
- Packages export source. Import another package by name, through its public entry.
- A feature uses another feature only through its `index.ts`.
- The web app has no route handlers, Server Actions or backend-for-frontend. Server Components render layouts and static chrome; data is fetched in the browser ([ADR 0009](docs/adr/0009-frontend-stack.md)). Nothing lints `'use server'`.
- At most 3 folders inside `src/` (route groups don't count) and kebab-case names. Only `apps/web/src` is tested for this. A new folder appears with its first real file.

## Rules no tool fully checks

- Every product query filters by `organizationId`. The one exception is the stale-run sweep ([ADR 0007](docs/adr/0007-phase-2-backend.md), amendment).
- A transaction that writes session state locks the session row first, and every executor write goes through the fenced function ([ADR 0011](docs/adr/0011-sse-gateway.md)).
- Model output, tool results and customer text are untrusted data: no `dangerouslySetInnerHTML`, pass text to the model in `untrusted()` blocks, keep tool inputs strict ([ADR 0008](docs/adr/0008-generative-ui-runtime.md), [ADR 0010](docs/adr/0010-agent-integration.md)).
- The agent proposes. It gets no tool that acts.
- A committed migration is never edited.
- Case visibility by role is an assumption that still needs PRD confirmation (ADR 0007). Don't treat it as a requirement.

## Gate A

Before you change what `contracts`, `catalog` or `renderer` export, or a catalog snapshot: list the exports, get the owner's approval, only add, and record it (`gate-a-review` skill). Only the catalog is checked by a test.

## Where to look

| Question                        | Document                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| Setup, commands, hooks, commits | [development](docs/development.md)                                                 |
| Running services, database      | [runbook](docs/runbook.md)                                                         |
| CI, Dependabot                  | [CI guide](docs/ci-cd.md)                                                          |
| Web layout, naming, imports     | [frontend architecture](docs/frontend-architecture.md)                             |
| Threats and mitigations         | [threat model](docs/threat-model.md)                                               |
| Why something is the way it is  | [ADRs](docs/adr/)                                                                  |
| Product requirements            | [PRD](docs/CaseLens%20Product%20Requirements%20and%20Technical%20Architecture.pdf) |
| Guards, permissions, this setup | [Claude Code environment](docs/claude-code/README.md)                              |
