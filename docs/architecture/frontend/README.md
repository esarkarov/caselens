# Web app architecture

**Status:** Approved by the owner, 28 December 2026. This folder is the source of truth for folders, responsibilities and file names in `apps/web/src`.

**The migration is in progress.** The [roadmap](refactoring-roadmap.md#finished-slices) names the finished slices; the rest of the code still has the old structure. These documents describe the target. No file moves before the owner has approved the audit, the file-level migration matrix and the batch that contains the file.

## Documents

| Document                                                      | Read it for                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Architecture decision](architecture-decision.md)             | What was chosen, what was rejected and why                       |
| [Folder and coding standard](folder-and-coding-standard.md)   | Where a file goes, what each folder may import, naming, testing  |
| [Refactoring roadmap](refactoring-roadmap.md)                 | The order of work, the approvals and the rules for a batch       |
| [ADR 0016](../../adr/0016-web-responsibility-folders.md)      | The dated record and what it supersedes                          |
| [Frontend architecture guide](../../frontend-architecture.md) | Imports, client and server components, performance and behaviour |

## Authority

1. The owner's explicit instructions.
2. The architecture decision.
3. The folder and coding standard.
4. The refactoring roadmap.

Security rules, the page policy, the API and package boundaries, Gate A and every decision that is not about web folders and layers stay in force. If two of these documents disagree, report it and stop; don't choose one silently.

## Target and today

| Subject      | Target                                                                 | Code on 28 December 2026                                                                             |
| ------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Feature root | Only `index.ts`, `README.md` and files the owner approved by name      | In the unfinished features, hooks, `queries.ts`, plain modules and test doubles stand at the root    |
| Folders      | One folder per responsibility, in every feature and entity             | `components/` in every feature; `workspace` also has `domain/`, `application/` and `infrastructure/` |
| Entities     | The same folder rules, with `index.ts` and `rules.ts` at the root      | The target                                                                                           |
| `shared/`    | A home for every file, proposed by the audit and approved by the owner | The target: `api-client/`, `constants/`, `hooks/`, `models/`, `sse/`, `ui/`, `utils/`                |
| Enforcement  | Rules for the new folders, and a root check for finished features      | Rules for the old and the new folders; the root check covers the finished slices                     |

The current place of a file is not a reason to keep it there.
