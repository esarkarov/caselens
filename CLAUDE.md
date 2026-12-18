# CaseLens

An agentic case-resolution workspace for support teams: the agent investigates a support case with read-only tools and proposes, a human approves, the server executes.

- A modular monolith in a pnpm and Turborepo monorepo: one Next.js app (`apps/web`), one Fastify API (`apps/api`), one PostgreSQL database.
- Packages: `contracts` (Zod schemas), `catalog` (UI components the agent may use), `renderer` (React surfaces), `agent` (runners and tools), `db` (Drizzle), `fixtures`, `evals`, `config`.
- TypeScript, React, TanStack Query, Tailwind, Better Auth, the Vercel AI SDK, Vitest and Playwright.

## Starting a session

- Open the repository root. Settings, permissions and hooks load only from the folder Claude Code was started in. If your working directory is not the root, say so before doing anything else ([environment guide](docs/claude-code/README.md#start-at-the-repository-root)).
- A session starts with the branch and a count of changed paths, no more. Run `git status` when a task starts.

## Working agreement

- The owner runs every git command that writes, `fetch` included. End a task with a commit plan (`commit-plan` skill): Conventional Commits with a header of at most 72 characters, `git add` with explicit paths in double quotes (Windows cmd), never `.` or `-A`, and the expected `git diff --cached --stat`. Git hooks are active: every message must pass commitlint and staged files ESLint, Prettier and Gitleaks.
- Never print, log or write a secret value. Don't read `.env*` files; `.env.example` is the reference.
- Report only what you verified. List the rest under "Not proven locally".
- Write no unnecessary comments.
- Never `npx` (the guard asks): use `pnpm exec` in the package folder or a package script.
- A guard or permission that blocks you is a decision. Don't rephrase a command to get around it; report it.

## Documentation authority

When sources disagree, the higher one wins, and you say that they disagree: (1) the owner's explicit instructions; (2) product and domain requirements, security rules included; (3) current code, as evidence of what exists and not proof that it is right; (4) ADRs and technical documents, followed by default while valid, not permanent; (5) general practice checked against official documentation.

- **The owner directs something a record forbids** (an ADR, a guide, a folder rule): do it, without refusing or asking permission. In the same change record the supersession (`record-decision`) and update the rule and test that enforce it.
- **Stop and ask once, stating the cost,** only if that would break tenant isolation, the handling of untrusted model output, secrets, Gate A's frozen schemas, or the rule that the owner runs git.
- An instruction covers the current task. It becomes standing only when recorded.
- **You find the conflict yourself:** name the statements, explain the consequences, propose an approach, separate product constraints from conventions, and stop. Once approved, update the documents and add an ADR or a dated amendment.
- Never rewrite accepted ADR text. Details: [documentation governance](docs/claude-code/documentation-governance.md).

## Engineering principles

Depth: [architecture principles](docs/claude-code/architecture-principles.md).

- Simplicity over abstraction. Separate concerns; high cohesion, controlled coupling, one dependency direction.
- Organize by feature, with vertical slices where they let a feature change on its own.
- Strong typing and explicit contracts. Reuse when two consumers justify it.
- Composition over inheritance; inject dependencies where that helps testing or decoupling.
- Design for testability, maintenance and security. Measure before optimizing. Be consistent without being rigid.

## Architecture

`pnpm check:boundaries` judges the boundaries. Don't weaken a rule to make code pass.

- **Frontend:** Server Components render layouts and static chrome; data is fetched in the browser. No route handlers, Server Actions or backend-for-frontend ([ADR 0009](docs/adr/0009-frontend-stack.md)). Nothing lints `'use server'`.
- **Backend:** vertical slices in `apps/api/src/features`, cross-cutting code in `src/platform`. A feature uses another only through its `index.ts`.
- **Shared packages:** they export source; import them by name through the public entry. [ADR 0002](docs/adr/0002-package-boundaries.md): the AI SDK only in `packages/agent`, Drizzle only in `packages/db`, Better Auth only in `apps/api/src/platform/auth`, and `contracts` depends on Zod only.
- **Domain logic:** a rule has one home that can enforce it, usually an API service, backed by a constraint where possible.
- **Persistence:** repositories hold queries, services open transactions. A committed migration is never edited.
- **API contracts:** Zod schemas in `contracts`, with inferred types, validated at runtime on both sides.
- **Generative UI and agent:** the model proposes a surface of catalog components, validated before rendering. The agent gets no tool that acts.
- At most 4 folders inside `src/` (route groups don't count) and kebab-case names; only `apps/web/src` is tested for this. A new folder appears with its first real file.
- Environment variables are read only in `apps/api/src/platform/config` and the tooling files ESLint lists. Scripts are not an exception.

## Rules no tool fully checks

- Every product query filters by `organizationId`. The two exceptions are the stale-run sweep and the approval expiry sweep ([ADR 0007](docs/adr/0007-phase-2-backend.md), amendment and status note).
- A transaction that writes session state locks the session row first, and every executor write goes through the fenced function ([ADR 0011](docs/adr/0011-sse-gateway.md)).
- Model output, tool results and customer text are untrusted data: no `dangerouslySetInnerHTML`, pass text to the model in `untrusted()` blocks, keep tool inputs strict ([ADR 0008](docs/adr/0008-generative-ui-runtime.md), [ADR 0010](docs/adr/0010-agent-integration.md)).
- Case visibility by role: `tier1` sees assigned cases, `tier2` and `manager` all, `admin` gets `403`, a hidden case is `404` (ADR 0007, amendment). It says nothing about audit, replay or usage (ADR 0013).

## TypeScript

Strict types, without unnecessary `any`; `unknown` for untrusted values. Infer locally and declare public API types. Model states as discriminated unions, narrow and validate, and parse at every external boundary. Avoid assertions and duplicated types; use type-only imports. Handle errors with their cause and leave no floating promise. Keep constants and configuration next to their use. Add no abstraction that states nothing.

## Where code goes

Feature code, UI components, hooks, domain logic and tests stay with the feature that uses them; infrastructure in `platform` or the package that isolates the vendor; types and contracts that cross the wire in `contracts`. Shared code, constants, utilities and helpers move out only for a second consumer, into a module named for what it does. Every abstraction needs a responsibility and a consumer. No generic `utils`, `helpers`, `constants`, `services`, `hooks` or `types` folders.

## Quality

Every change is judged for correctness, readability, maintainability, testability, accessibility, security, performance, naming and documentation. No unnecessary comments, unexplained lint suppressions, dead code, unused dependencies or unnecessary files.

## Workflow

For a significant change: inspect the code; understand the behaviour; identify the constraints; weigh alternatives; present a plan; implement the smallest coherent solution; verify; report changes and limits. A small, unambiguous task needs no plan or approval.

Use the skill that matches the work ([catalog](docs/claude-code/skill-catalog.md)). Delegate to an agent ([catalog](docs/claude-code/agent-catalog.md)) only when specialist focus adds value; `software-architect`, `code-reviewer` and `security-engineer` are read-only.

## Verification

CI order: `pnpm format:check`, `lint`, `typecheck`, `test`, `check:boundaries`, `db:migrate`, `test:integration`, `build`; then `test:e2e`. Use the `verify-change` skill before you say a change works.

## Dependencies

- Add by name: `pnpm add <name>`. Don't name a version: for a release younger than 24 hours pnpm silently writes `minimumReleaseAgeExclude`. `pnpm-workspace.yaml` never gains a `minimumReleaseAge*` key. ADR 0009 allows an already-older version; naming any version asks the owner each time.
- Versions are exact and the same in every manifest. See the `add-dependency` skill.

## Gate A

Before you change what `contracts`, `catalog` or `renderer` export, or a catalog snapshot: list the exports, get the owner's approval, only add, and record it (`gate-a-review` skill). Tests snapshot the catalog schemas and the export names of `contracts` and `renderer`.

## Read when the task needs it

| Task                      | Read                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Frontend                  | [frontend architecture](docs/frontend-architecture.md), [ADR 0009](docs/adr/0009-frontend-stack.md)                 |
| Backend and security      | [`apps/api/CLAUDE.md`](apps/api/CLAUDE.md), [threat model](docs/threat-model.md)                                    |
| Database and migrations   | [runbook](docs/runbook.md), [ADR 0007](docs/adr/0007-phase-2-backend.md)                                            |
| Testing and CI            | [development](docs/development.md), [CI guide](docs/ci-cd.md)                                                       |
| Why something is so       | [ADRs](docs/adr/)                                                                                                   |
| Product behaviour         | [PRD](docs/CaseLens%20Product%20Requirements%20and%20Technical%20Architecture.pdf)                                  |
| Guards, hooks, this setup | [environment guide](docs/claude-code/README.md), [hooks and permissions](docs/claude-code/hooks-and-permissions.md) |
