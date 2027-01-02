# Web refactoring roadmap

**Status:** The folder migration ended on 29 December 2026, and batch 12 on 30 December 2026. The approved work on the engineering standard and the closing review M17b ended on 31 December 2026, so the responsibility folders are finished. Since 2 January 2027 the folders are refactored inside, one after another ([section 5](#5-what-comes-next)); `approvals` is done and is the reference. The owner approved this roadmap on 28 December 2026 and then each batch.
**Read it for:** what was done, the rules for a later move, and what comes next. Where a file goes is in the [standard](folder-and-coding-standard.md).

## 1. Result

Every feature and every entity in `apps/web/src`, and `shared/`, has the [approved architecture](architecture-decision.md). The batches kept product behaviour, wording and design, apart from the corrections that the owner approved by name.

## 2. What was done

| Step | Content                                                                   | State                             |
| ---- | ------------------------------------------------------------------------- | --------------------------------- |
| 1    | `send-command` and its safety tests, the last step of the old plan        | Done (`5573354`)                  |
| 2    | The repository's documents and instructions in line with the architecture | Done                              |
| 3    | Live audit of every source file                                           | Accepted by the owner             |
| 4    | Target trees and the file-level migration matrix                          | Approved by the owner             |
| 5    | Batches 1 to 10: safety tests, rules for the new folders, then the moves  | Done                              |
| 6    | Batch 11: the rules for the old folders removed, the documents corrected  | Done on 29 December 2026          |
| 7    | Batch 12: later steps that change code, not only places                   | Done; step 3 is left on purpose   |
| 8    | Forms and M17a                                                            | Done on 30 December 2026          |
| 9    | The [engineering standard](engineering-standard.md) and its first batches | Done on 31 December 2026          |
| 10   | M17b, the closing review of the redesign                                  | Done on 31 December 2026          |
| 11   | M17c, the polish after the closing review                                 | Done on 31 December 2026          |
| 12   | Phase 7 from P7-S7, then Phase 8                                          | Open; each needs its own approval |
| 13   | `components/` of every feature and entity becomes `ui/`                   | Done on 2 January 2027            |
| 14   | `approvals` inside: layers, model, one component per file, names          | Done on 2 January 2027            |
| 15   | The other folders inside, in the order of [section 5](#5-what-comes-next) | Open; each needs its own approval |

## 3. Rules for a later move

1. **A file moves only with the owner's approval.** Name the exact current path, the target path, the reason, the consumers and the tests.
2. Read every affected source file and its tests before proposing the move.
3. Pure moves, extractions that keep behaviour, and intended behaviour changes are separate changes.
4. Behaviour, API contracts, query keys, cache behaviour, accessibility, wording and design stay as they are.
5. Every existing test assertion stays; [only names in it may change](engineering-standard.md#9-tests). A new independent unit gets its own tests.
6. **A change that moves a file also moves its protection.** The dependency rule, its planted violation and every test that reads the file by path change with it. No file may lose a rule without the owner's approval.
7. Command safety stays: idempotency keys, protection against double clicks, conflict handling, safe retries, uncertain outcomes, server re-reads and typed reasons.
8. No dependency, global store, API, database, contract, catalog, renderer or CI change without its own approval.
9. No empty folders, no files for a single trivial function, no mechanical renames: each new name has its own reason in the approved plan.
10. Afterwards, search for the old paths, also in documents, comments and `vi.mock`.

### Protection that would disappear without a report

A dependency rule whose pattern matches no file passes. These rules and tests name single files, so a move or a new name has to change them:

| Rule or test                                                            | Names                                                                                   | A stale name                                                        |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `web-api-transport-passed-in`                                           | `send-command`, `session-stream`, `run-events` and `surface-origin` in `workspace/api/` | Fails: a test in `boundaries.test.ts` keeps the four files in place |
| `web-layered-*`, `caselens/web-layered-features`, the folder test       | The folders in `packages/config/eslint/web-layered-slices.json`                         | Fails: the folder test refuses `mappers/` and `repositories/`       |
| `web-services-transport-passed-in`                                      | `send-command` in `workspace/api/`                                                      | Reported at the service that imports the file                       |
| `web-surface-at-pure`, `web-surface-at-no-react`                        | `audit/utils/surface-at.ts`                                                             | The file falls under `web-pure-folders`, which reports the renderer |
| `web-pure-folders`, `web-error-checks-alone`                            | `shared/api/error-checks.ts`                                                            | Reported at the files in `utils/` that import it                    |
| `client-constants.test.ts` in `tests/repo/src`                          | `request-layout.ts` and `request-skeleton.tsx` of `approvals`                           | Fails                                                               |
| `web-components-api`                                                    | The five files in `api/` that hold query options or read an error                       | Reported at the component that imports the file                     |
| `role-permissions.test.ts`, `marker-colour.test.ts` in `tests/repo/src` | Web files by path                                                                       | Fails                                                               |

## 4. Stop and ask

What the owner's prompt asks for is approved by it and needs no second question ([root rule](../../../CLAUDE.md#the-owners-prompt-comes-first)). For what the prompt doesn't cover, stop when the owner or responsibility of a file is unclear; when a move changes client or server execution, caching, a query key, a public export or a contract; when a test assertion would have to change; when a file would lose a rule; when a dependency, a folder name or an abstraction is new; when a feature or entity needs a new import of another; when command safety, permissions, money or execution may change; or when the work grows beyond what was approved.

## 5. What comes next

The order of the owner (2 January 2027). Each step needs its own prompt, and the owner reads the code before the commit.

| Order | Folder                                                                                                          | State                                                      |
| ----- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1     | `features/approvals`                                                                                            | Done; the reference                                        |
| 2     | `shared/api`, which was `shared/api-client`                                                                     | Done on 2 January 2027                                     |
| 3     | The other features, one by one: `audit`, `auth`, `cases`, `home`, `navigation`, `policies`, `settings`, `usage` | Open; their order is not decided                           |
| 4     | `features/workspace`, the last feature                                                                          | Open                                                       |
| 5     | The rest of `shared/`, together with `app/`                                                                     | Open; the last step                                        |
| –     | `entities/`                                                                                                     | In parallel to step 5 or after it; the owner decides later |

**Until its turn a folder keeps its old structure, and new code in it follows the old one.** The differences are in the [standard](folder-and-coding-standard.md#16-folders-that-wait-for-their-turn).

**At the turn of a folder:**

1. Refactor it in the order of [rule 8 of the standard](folder-and-coding-standard.md#1-core-rule).
2. Add its entry to `packages/config/eslint/web-layered-slices.json`. This switches on the import rules, the lint limit and the folder names.
3. Remove what allowed its old structure: its file in `WEB_API_FOR_COMPONENTS` of `.dependency-cruiser.cjs`, a single-file rule that names it, and its old files in `tests/repo/src/fixture-repo.ts`.
4. Read its errors with `classifyApiError` of `shared/api` where several kinds are told apart.
5. Update its README: the layers, where a change belongs, and the traps.

**Decided by the owner (2 January 2027):**

- **`app/` is refactored at the end,** together with the rest of `shared/`.
- **Services may use a repository.** The rule for this is added with `workspace`, because `web-layered-repository-importers` lets only hooks import one today.

**To decide on the way:** where an open connection stands (`auth`, `workspace`).
