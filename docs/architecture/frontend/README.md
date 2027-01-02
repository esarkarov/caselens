# Web app architecture

**Status:** Approved by the owner, 28 December 2026. This folder is the source of truth for folders, responsibilities and file names in `apps/web/src`.

**The reference is `features/approvals`** (owner, 2 January 2027). Every folder has the responsibility folders; the other features, `shared/` and the entities get the layers of the reference one by one ([roadmap](refactoring-roadmap.md#5-what-comes-next)). Until its turn a folder keeps its old structure, also for new code. A file moves only with the owner's approval.

## Documents

| Document                                                      | Read it for                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Architecture decision](architecture-decision.md)             | What was chosen, what was rejected and why                       |
| [Folder and coding standard](folder-and-coding-standard.md)   | **The rules:** data flow, folders, imports, style, names, tests  |
| [Engineering standard](engineering-standard.md)               | The criteria for services, guards, splitting, words and tests    |
| [Refactoring roadmap](refactoring-roadmap.md)                 | What was done, the rules for a later move and what comes next    |
| [ADR 0016](../../adr/0016-web-responsibility-folders.md)      | The dated record and what it supersedes                          |
| [Frontend architecture guide](../../frontend-architecture.md) | Imports, client and server components, performance and behaviour |

## Authority

1. The owner's current prompt ([root rule](../../../CLAUDE.md#the-owners-prompt-comes-first)).
2. The architecture decision.
3. The folder and coding standard.
4. The engineering standard.
5. The refactoring roadmap.

Security rules, the page policy, the API and package boundaries, Gate A and every decision that is not about web folders and layers stay in force until the prompt says otherwise; the root rule names the few cases that stop the work. If two of these documents disagree and the prompt doesn't settle it, report it and stop that part; don't choose one silently.

## The structure and what checks it

| Subject      | Structure                                                                                                                       | Check                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Feature root | Only `index.ts`, `README.md` and files the owner approved by name                                                               | `tests/repo/src/web-conventions.test.ts`, for every feature             |
| Folders      | One folder per responsibility, in every feature and entity                                                                      | The same test                                                           |
| Layers       | `mappers/` and `repositories/`, and who imports which layer, in the folders of `packages/config/eslint/web-layered-slices.json` | The same test, `pnpm check:boundaries`, `pnpm lint`                     |
| Entities     | The same folder rules, with `index.ts` and, for `session`, `rules.ts` at the root                                               | The same test                                                           |
| `shared/`    | `api/`, `constants/`, `hooks/`, `models/`, `sse/`, `ui/`, `utils/`                                                              | Import rules only; no test checks the folder names                      |
| Imports      | The tables of the [standard](folder-and-coding-standard.md#3-folders-of-a-feature)                                              | [What enforces what](../../frontend-architecture.md#what-enforces-what) |
