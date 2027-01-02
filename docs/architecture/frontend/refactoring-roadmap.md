# Web refactoring roadmap

**Status:** The folder migration ended on 29 December 2026, and batch 12 on 30 December 2026. The approved work on the engineering standard and the closing review M17b ended on 31 December 2026, so the folders and layers of the web architecture are finished. Since 2 January 2027 the features are refactored inside, one after another, names included; approvals is the first. The owner approved this roadmap on 28 December 2026 and then each batch.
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
| 14   | Each feature inside: responsibilities, rules and names. First: approvals  | Open; each needs its own approval |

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
| `web-api-transport-passed-in`                                           | `send-decision` in `approvals/api/`                                                     | Fails: the same test                                                |
| `web-services-transport-passed-in`                                      | `send-command` in `workspace/api/`                                                      | Reported at the service that imports the file                       |
| `web-surface-at-pure`, `web-surface-at-no-react`                        | `audit/utils/surface-at.ts`                                                             | The file falls under `web-pure-folders`, which reports the renderer |
| `web-components-api`                                                    | The six files in `api/` that hold query options or read an error                        | Reported at the component that imports the file                     |
| `role-permissions.test.ts`, `marker-colour.test.ts` in `tests/repo/src` | Web files by path                                                                       | Fails                                                               |

## 4. Stop and ask

What the owner's prompt asks for is approved by it and needs no second question ([root rule](../../../CLAUDE.md#the-owners-prompt-comes-first)). For what the prompt doesn't cover, stop when the owner or responsibility of a file is unclear; when a move changes client or server execution, caching, a query key, a public export or a contract; when a test assertion would have to change; when a file would lose a rule; when a dependency, a folder name or an abstraction is new; when a feature or entity needs a new import of another; when command safety, permissions, money or execution may change; or when the work grows beyond what was approved.
