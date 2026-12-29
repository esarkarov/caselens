# Web refactoring roadmap

**Status:** Approved by the owner, 28 December 2026. The order of work is approved; each batch needs its own approval.
**Replaces:** the plan that moved `workspace` and `approvals` into `domain/`, `application/` and `infrastructure/`.
**Today:** the migration is in progress. The [finished slices](#finished-slices) have the approved structure; the rest of the code still has the old one.

## 1. Objective

Bring `apps/web/src` to the [approved architecture](architecture-decision.md) and keep product behaviour, wording and design unchanged.

## 2. Order of work

| Step | Content                                                                         | Gate                                              | State on 28 December 2026 |
| ---- | ------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------- |
| 1    | Commit `send-command` and its safety tests, the last step of the old plan       | The secret scan is clean                          | Committed (`5573354`)     |
| 2    | Bring the repository's documents and instructions in line with the architecture | The owner approves the file-by-file plan          | This change               |
| 3    | Live audit of every source file                                                 | The owner accepts the audit                       | Accepted                  |
| 4    | Target trees and the file-level migration matrix                                | The owner approves the matrix and the first batch | Approved                  |
| 5    | Migration in batches                                                            | The owner approves each batch                     | Batches 1 to 10 done      |
| 6    | Final check of rules and documents                                              | The owner accepts the result                      | Not started               |
| 7    | Forms, then M17, Phase 7 and Phase 8                                            | Each has its own approval                         | Not started               |

### Finished slices

`shared/`; the entities `case`, `person`, `policy` and `session`; the features `approvals`, `audit`, `auth`, `cases`, `home`, `navigation`, `policies`, `settings`, `usage` and `workspace`. `FINISHED_SLICES` in `tests/repo/src/web-conventions.test.ts` checks the roots of the entities and features. Each batch adds its own.

### What stays from the old plan

- Its finished work stays in the history. Nothing is reversed automatically. Its remaining steps are cancelled.
- These results hold until the audit has checked them: `entities/` with `case`, `person`, `policy` and `session`; the two entries of `entities/session`; the list of five imports between features, which may only get shorter.

## 3. Rules for every batch

1. The live repository is authoritative over snapshots and old audits.
2. Read every affected source file and its tests before proposing a change.
3. Each item of the matrix names the exact current path, the target path, the reason, the consumers, the tests, the risks and the verification.
4. Pure moves, extractions that keep behaviour, and intended behaviour changes are separate. A batch doesn't mix them.
5. Behaviour, API contracts, query keys, cache behaviour, accessibility, wording and design stay as they are.
6. Every existing test assertion stays. A new independent unit gets its own tests.
7. **A batch that moves a file also moves its protection.** The dependency rule, its planted violation and every test that reads the file by path change in the same batch. No file may lose a rule without the owner's approval.
8. **From the first batch on, a check enforces that a finished feature has only approved files at its root.** It covers the finished features and grows with each batch.
9. The batch that empties `domain/`, `application/` or `infrastructure/` replaces the rule of that folder.
10. Command safety stays: idempotency keys, protection against double clicks, conflict handling, safe retries, uncertain outcomes, server re-reads and typed reasons.
11. No dependency, global store, API, database, contract, catalog, renderer or CI change without its own approval.
12. No empty folders, no files for a single trivial function, no mechanical renames.

### Protection that would disappear without a report

Only a finished slice has a check that blocks a new folder. Some rules simply stop matching when a file moves:

| Rule or test                                                                                            | Why it stops matching                                                | Changes with                                 |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------- |
| `web-plain-module-no-ui`                                                                                | It matches only files directly at the root of a feature or entity    | The first batch that moves such a file       |
| `web-rules-use-entity-rules`                                                                            | It covers only the feature root, `domain/` and `application/`        | The same batch                               |
| The exceptions for `shell-context.ts` and `session-end.ts`                                              | They name fixed paths                                                | The `navigation` and `auth` batches          |
| `web-domain-pure`, `web-application-*`, `web-infrastructure-direction`, `web-components-no-application` | Their folders empty, and they don't match inside a capability folder | Each `workspace` batch that empties a folder |
| `tests/repo/src/fixture-repo.ts`                                                                        | Its planted violations stand in the old folders                      | Each rule above                              |
| `tests/repo/src/role-permissions.test.ts`                                                               | It reads two web files by path and fails when they move              | The `settings` and `audit` batches           |
| `tests/repo/src/marker-colour.test.ts`                                                                  | It lists four web components by path and fails when one moves        | The batch that moves one                     |

## 4. The audit (step 3)

It reads every production module and test in `app`, `features`, `entities` and `shared`, and changes nothing. It delivers:

- a matrix with one row per file: current path, kind, responsibility, runtime dependencies, imports and consumers, issue, proposed place, action, behaviour and test risk, confidence;
- a map of imports, and an inventory of components, hooks, requests, types and tests;
- a target tree for each feature and entity, and for `workspace` at least two trees, with and without capability folders;
- a home for **every** file in `shared/`, providers and theme included, and a recommendation with a reason for every shared component;
- a place with a reason for each file whose responsibility is not obvious, such as `send-command.ts` and `session-end.ts`;
- a review of the command and approval safety: idempotency, double submission, conflicts, retries, uncertain outcomes, refusals and typed reasons, with the tests that cover them;
- open questions.

It starts with a baseline: branch, commit, working tree, manifests and the installed Next.js documentation. It separates facts, inferences and recommendations. A file proposed to stay where it is needs a concrete reason.

## 5. The migration matrix (step 4)

For every file: current and target path; keep, move, rename, extract, split, merge or remove (only if proven unused); reason; imports, exports and consumers; tests and acceptance criteria; client, query and API effects; the rules and tests that protect it, and how they move; risk and recovery; batch and order.

It also proposes the new dependency rules. At least: `utils/`, `models/` and `constants/` reach no React, TanStack Query or transport code; `api/` imports nothing directly from React and no hook or component, but may import `queryOptions` and types from TanStack Query; production code never imports `testing/`. The rules also match inside capability folders.

The batches are small. The first one is chosen for risk, learning value and dependencies, not because a feature is the largest.

## 6. A batch (step 5)

1. Show the exact plan and paths, with the rules and tests that move.
2. Confirm that it stays in scope and changes no behaviour.
3. Implement only the approved batch.
4. Read the diff; search for old paths, stale imports and references in documents.
5. Run the agreed checks once on the final state.
6. Report changed files, checks with counts, risks, deviations, what is not proven locally and the proposed next batch.
7. Stop and wait for approval.

## 7. Final check (step 6)

Every rule matches the approved folders and has a planted violation; no rule for an old layer remains; the root check covers every feature and entity; the full verification has run; the documents describe the real tree.

## 8. Stop and ask

Stop when the owner or responsibility of a file is unclear; when a move changes client or server execution, caching, a query key, a public export or a contract; when a test assertion would have to change; when a file would lose a rule; when a dependency, a folder name or an abstraction is new; when a feature or entity needs a new import of another; when command safety, permissions, money or execution may change; when the code differs from the approved audit; or when the work grows beyond the batch.
