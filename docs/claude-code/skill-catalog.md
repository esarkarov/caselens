# Skill catalog

The skills in `.claude/skills`. Each is also a slash command with its folder name. Skills marked "you" run only when you type the command, so their descriptions are not loaded into sessions.

## Commands

| Skill               | Purpose                                   | When to use                         | Source                                                      |
| ------------------- | ----------------------------------------- | ----------------------------------- | ----------------------------------------------------------- |
| `implement-feature` | Requirement to verified diff              | You: `/implement-feature <feature>` | [CaseLens](../../.claude/skills/implement-feature/SKILL.md) |
| `review-change`     | Eight-step review with ranked findings    | You: `/review-change`               | [CaseLens](../../.claude/skills/review-change/SKILL.md)     |
| `refactor`          | Behaviour-preserving restructuring        | You: `/refactor <what and why>`     | [CaseLens](../../.claude/skills/refactor/SKILL.md)          |
| `test`              | Add or fix tests and run them             | You: `/test <behaviour or file>`    | [CaseLens](../../.claude/skills/test/SKILL.md)              |
| `dependency-check`  | Evaluate a dependency, install nothing    | You: `/dependency-check <package>`  | [CaseLens](../../.claude/skills/dependency-check/SKILL.md)  |
| `phase-task`        | Audit, decisions, approved implementation | You: `/phase-task`                  | [CaseLens](../../.claude/skills/phase-task/SKILL.md)        |

`/architecture-review` and `/security-review` are the skills of those names below. According to the Claude Code documentation, a project skill replaces a built-in command (`/security-review`) in a terminal session and a bundled skill (`/code-review`) of the same name. `/review` is not ours: it stays an alias of the bundled review, so type `/review-change`.

## Engineering

| Skill                       | Purpose                            | When to use                            | Source                                                              |
| --------------------------- | ---------------------------------- | -------------------------------------- | ------------------------------------------------------------------- |
| `architecture-review`       | Judge structure and boundaries     | A structural change or design question | [CaseLens](../../.claude/skills/architecture-review/SKILL.md)       |
| `vertical-slice-design`     | Plan a feature end to end          | Before building something visible      | [CaseLens](../../.claude/skills/vertical-slice-design/SKILL.md)     |
| `refactoring`               | Restructure safely                 | Moving, renaming, extracting           | [CaseLens](../../.claude/skills/refactoring/SKILL.md)               |
| `nextjs-app-router`         | App Router within ADR 0009         | Routes, layouts, component boundaries  | [CaseLens](../../.claude/skills/nextjs-app-router/SKILL.md)         |
| `react-component-design`    | Components, hooks, state ownership | Creating or splitting components       | [CaseLens](../../.claude/skills/react-component-design/SKILL.md)    |
| `frontend-performance`      | Measured web performance           | A performance problem or claim         | [CaseLens](../../.claude/skills/frontend-performance/SKILL.md)      |
| `fastify-api-design`        | Routes, validation, errors         | Adding or changing a route             | [CaseLens](../../.claude/skills/fastify-api-design/SKILL.md)        |
| `backend-domain-design`     | Rules, states, transactions        | New logic or write paths               | [CaseLens](../../.claude/skills/backend-domain-design/SKILL.md)     |
| `database-design`           | Schema, migrations, queries        | A schema change or slow query          | [CaseLens](../../.claude/skills/database-design/SKILL.md)           |
| `typescript-best-practices` | Sound types and async code         | Type design or a hard type error       | [CaseLens](../../.claude/skills/typescript-best-practices/SKILL.md) |
| `testing-strategy`          | Test level and shape               | Before writing or fixing tests         | [CaseLens](../../.claude/skills/testing-strategy/SKILL.md)          |
| `code-review`               | Review criteria and severities     | Before calling a change ready          | [CaseLens](../../.claude/skills/code-review/SKILL.md)               |
| `security-review`           | Threat-model review                | A change near a trust boundary         | [CaseLens](../../.claude/skills/security-review/SKILL.md)           |
| `dependency-evaluation`     | Criteria for a dependency          | Before proposing one                   | [CaseLens](../../.claude/skills/dependency-evaluation/SKILL.md)     |
| `documentation-maintenance` | Keep documents true                | After behaviour or convention changes  | [CaseLens](../../.claude/skills/documentation-maintenance/SKILL.md) |

## Project procedures

| Skill             | Purpose                              | When to use                             | Source                                                    |
| ----------------- | ------------------------------------ | --------------------------------------- | --------------------------------------------------------- |
| `verify-change`   | The verification sequence and report | Before saying a change works            | [CaseLens](../../.claude/skills/verify-change/SKILL.md)   |
| `commit-plan`     | The commits the owner runs           | At the end of a task that changed files | [CaseLens](../../.claude/skills/commit-plan/SKILL.md)     |
| `gate-a-review`   | Approval of public exports           | Before changing a Gate A package        | [CaseLens](../../.claude/skills/gate-a-review/SKILL.md)   |
| `add-dependency`  | Install without weakening the gate   | Before any `pnpm add`, `up` or `remove` | [CaseLens](../../.claude/skills/add-dependency/SKILL.md)  |
| `record-decision` | ADRs and dated amendments            | When a decision is made or superseded   | [CaseLens](../../.claude/skills/record-decision/SKILL.md) |

## Third-party reference text

Vendored, reviewed and manual only. A CaseLens skill sends Claude to them by path, and its "CaseLens overrides" section wins over them.

| Skill                         | Purpose                           | When to use                      | Source                                                                        |
| ----------------------------- | --------------------------------- | -------------------------------- | ----------------------------------------------------------------------------- |
| `vercel-react-best-practices` | React and Next.js performance     | Through `frontend-performance`   | [vercel-labs/agent-skills](third-party-skills.md#vercel-react-best-practices) |
| `vercel-composition-patterns` | React composition                 | Through `react-component-design` | [vercel-labs/agent-skills](third-party-skills.md#vercel-composition-patterns) |
| `web-design-guidelines`       | Interface and accessibility rules | Through `react-component-design` | [vercel-labs/agent-skills](third-party-skills.md#web-design-guidelines)       |
| `fastify-best-practices`      | Fastify behaviour                 | Through `fastify-api-design`     | [mcollina/skills](third-party-skills.md#fastify-best-practices)               |
| `postgres-best-practices`     | PostgreSQL rules                  | Through `database-design`        | [supabase/agent-skills](third-party-skills.md#postgres-best-practices)        |
