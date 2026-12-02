# CaseLens architecture decision register

- Date: 2026-12-03. Status: **proposal for owner review**.
- Purpose: one place that lists (A) the decisions already recorded and where each stands today, (B) the tensions between recorded decisions that the review found, and (C) the new decisions the [target architecture](target-architecture.md) proposes, each with a recommendation and what approving it would change.
- Authority: this register changes nothing. Accepted ADR text is never rewritten (CLAUDE.md). An approved proposal becomes a **new ADR or a dated amendment** through the `record-decision` skill, with the enforcing rule and its tests in the same change. Companions: [assessment](architecture-assessment.md), [roadmap](architecture-migration-roadmap.md).

## A. Recorded decisions and their standing

"Standing" is what the review verified against the code on 2026-12-03 at commit `3b1048a`.

| ADR  | Title                                            | Standing                            | Notes from the review                                                                                                                                                                                                    |
| ---- | ------------------------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0001 | Monorepo and workspace layout                    | In force; two amendments            | README-only folders exist as the 2026-12-02 amendment lists. Phase 6 and 7 folders will be created with their first file.                                                                                                |
| 0002 | Package boundaries and source exports            | In force                            | Graph matches `ALLOWED_WORKSPACE_DEPS`; checker passes. Rule 4 (no hand-written duplicates) is not mechanical and has two soft violations (assessment F-14).                                                             |
| 0003 | Boundary-enforcement tool                        | In force                            | Rule additions need an amendment (see D-P04).                                                                                                                                                                            |
| 0004 | Runtime and dependency versions                  | In force                            | Pins hold in the manifests. Whether the held-back versions (`typescript` 6.0.3, `ai` 7.0.183) are still the newest eligible was **not re-checked** against the registry.                                                 |
| 0005 | Auth integration (Better Auth behind `AuthPort`) | In force; implemented               | CSRF token still Phase 7.                                                                                                                                                                                                |
| 0006 | SSE and same-origin routing                      | In force; production **unverified** | The measured rewrite behaviour in the 2026-12-02 amendment is relied on by the browser stream (ADR 0012). No proxy configuration exists in the repository (assessment F-09).                                             |
| 0007 | Phase 2 backend                                  | In force; one amendment             | The reaper exception is recorded with its own "Limits"; those limits are what T-02 addresses by type. The _Query API_ operator list is stale (additive). Case visibility by role is **still an unconfirmed assumption**. |
| 0008 | Generative UI runtime and Gate A                 | In force                            | The "eval case that fails without it" rule has no mechanism because `packages/evals` is empty (F-10). The renderer-does-no-networking text and its Consequences line are reconciled by ADR 0009.                         |
| 0009 | Frontend stack                                   | In force; three amendments          | Supersedes PRD 5.4 wording on server-side lists. Axios and the git-hook amendments reverse parts of `docs/frontend-stack-audit.md`. The `/me` probe text is superseded by ADR 0012.                                      |
| 0010 | Agent integration and tool execution             | In force; one passage superseded    | "No run routes yet" was superseded the same day by ADR 0011. The fake demo data in `packages/fixtures` is still the only `CaseDataPort` adapter.                                                                         |
| 0011 | SSE gateway and run routes                       | In force; one amendment             | Single-process topology and the 15 s revocation window are stated limits. Executor fencing is verified in code. Gate A additive exports listed there are present in the indexes.                                         |
| 0012 | Browser sequencer and session stream             | In force                            | Matches the code that was read (`session-stream.ts`, `use-session-stream.ts`, the head of `sequencer.ts`). Phase 6 changes the "not available yet" interaction handling it describes.                                    |

CLAUDE.md files (root, `apps/api`, `apps/web`) were read as recorded decisions. They are consistent with the ADRs above. The one wording gap: `apps/api/CLAUDE.md` calls feature isolation "convention, not enforced" apart from the `index.ts` rule, which matches the code.

## B. Tensions between recorded decisions

CLAUDE.md asks that disagreements are reported, not resolved silently. None blocks work; each needs either an owner decision or an update when the related phase begins.

| #   | Tension                                                                                                                                                                                                      | Resolution proposed                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| B1  | **PRD 5.4** ("server components for the shell and lists") against **ADR 0009**. Resolved on record: ADR 0009 supersedes the wording.                                                                         | None. Keep.                                                               |
| B2  | **ADR 0008** says the renderer does no networking while its Consequences name "the SSE client" as renderer work. Resolved on record by ADR 0009 (web owns the `EventSource`, renderer owns the sequencer).   | None. Keep.                                                               |
| B3  | **ADR 0008** requires an eval case before any catalog addition; the PRD places the eval runner in Phase 7, and `packages/evals` is empty. The catalog is frozen in practice.                                 | D-P12.                                                                    |
| B4  | **ADR 0007 amendment** says the reaper restriction "rests on call sites" and admits the types do not enforce it, while CLAUDE.md lists the reaper as the single recorded exception.                          | D-P02 (make the type enforce it).                                         |
| B5  | **PRD 5.4 and 8.3** require idempotency keys on mutating commands; **ADR 0011** implements idempotency for messages only, and the web client already sends an `idempotency-key` header that the API ignores. | D-P05 defines it per command for actions; no generic middleware proposed. |
| B6  | **PRD 8.2** lists the action statuses `executed, denied, pending_approval, rejected, expired, failed`; a safe two-phase execution needs an `executing` state.                                                | D-P05.                                                                    |
| B7  | **ADR 0011** limits the stream to one process and four streams per user; **PRD 5.4** says no background infrastructure. These agree. Platform defaults ("run two instances") would silently break the first. | D-P16.                                                                    |
| B8  | **CLAUDE.md** states case visibility by role "still needs PRD confirmation". Services, tests and the stream recheck already rely on it.                                                                      | D-P17 (owner confirms or corrects before Phase 6 builds approvals on it). |
| B9  | **`docs/frontend-stack-audit.md`** reads as an unapplied proposal and recommends choices the owner reversed (Axios, `msw`, `/me` probe, git hooks).                                                          | D-P14.                                                                    |

## C. Proposed decisions

All are **Proposed**; none is approved. "Needs" names what the owner must supply or what the change requires under CLAUDE.md. Effort uses S (under a day), M (days), L (a week or more). Dependencies refer to roadmap steps.

| ID    | Decision                                                                                                                                       | Recommendation                                                                 | Vehicle if approved                                                                    | Needs                                                            | Effort | Findings         |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------ | ---------------- |
| D-P01 | Make the session lock a typed capability (`LockedSession`) taken by every session-state writer (T-01).                                         | **Adopt, before Phase 6.**                                                     | New ADR; amends the "Session lock order" rule of ADR 0011 by reference.                | Owner approval. No Gate A impact.                                | M      | F-01             |
| D-P02 | Split `runs` into service, maintenance, registry, executor, phases, ending; keep reaper and shutdown out of route dependencies by type (T-02). | **Adopt, before Phase 6.**                                                     | Dated amendment to ADR 0007 (replaces the "Limits" caveat) and a note in ADR 0010.     | Owner approval. Behaviour-preserving.                            | M      | F-02, F-03, F-14 |
| D-P03 | Keep or revisit Axios as the web HTTP transport.                                                                                               | **Keep.** No action unless the owner wants to weigh the cost recorded in F-12. | None if kept. A superseding ADR if replaced.                                           | Owner choice only.                                               | S–M    | F-12             |
| D-P04 | Add `platform/validation` and the rule `service-no-http-or-auth` (T-03).                                                                       | **Adopt** with D-P02.                                                          | Amendment to ADR 0003; rule, fixture test and code move in one change.                 | Owner approval (a tool-enforced rule changes).                   | S      | F-04             |
| D-P05 | Actions: two-phase execution with an `executing` status, idempotent executor port, per-command idempotency (T-04).                             | **Adopt as the Phase 6 design.**                                               | New ADR "Actions and approvals", before code; migration for `actions` and `approvals`. | Owner approval; Gate A list for contracts.                       | L      | F-05, F-06       |
| D-P06 | Approval queue freshness: poll with TanStack Query, no organization-level stream (T-04 rule 7).                                                | **Poll.**                                                                      | Part of the D-P05 ADR.                                                                 | Owner approval.                                                  | S      | F-06             |
| D-P07 | May a requester approve their own above-limit action when their role would allow it?                                                           | **No** until the PRD owner says otherwise.                                     | Part of the D-P05 ADR.                                                                 | **Owner answer (a product question).**                           | S      | F-06             |
| D-P08 | Expand-and-contract rule: every migration is compatible with the previous API version for one release (T-08).                                  | **Adopt** at Phase 8 start.                                                    | New ADR, or amendment to ADR 0007.                                                     | Owner approval.                                                  | S      | F-09             |
| D-P09 | Session close-out: what ends a session, when `completed` and session `closed` are used, who may do it.                                         | Decide inside the D-P05 ADR.                                                   | Part of the D-P05 ADR.                                                                 | **Owner answer.** ADR 0011 notes nothing closes a session today. | S      | F-06             |
| D-P10 | Configurable DB pool (`DATABASE_POOL_MAX`); any principal cache only after measurement (T-07).                                                 | **Adopt the config now; defer the cache.**                                     | Config change (no ADR); ADR 0011 amendment only if the 15 s revocation window changes. | Owner approval to add an env variable.                           | S      | F-07             |
| D-P11 | First-load shape: additive `snapshot` on the session response, or server prefetch (T-06).                                                      | **Decide after M-5 measures.**                                                 | Gate A review for the contracts change; new ADR for server prefetch.                   | Measurement first; then owner approval.                          | S–M    | F-08             |
| D-P12 | Define "an eval case that fails without the component" and make `packages/evals` real (T-10).                                                  | **Adopt in Phase 7.**                                                          | Amendment to ADR 0008.                                                                 | Owner approval.                                                  | L      | F-10             |
| D-P13 | Run `pnpm agent:smoke` with a real key to measure first-attempt validity, latency and cost.                                                    | **Do early (M-3).**                                                            | None.                                                                                  | **Owner action:** supply a key; cost is real money.              | S      | F-10             |
| D-P14 | Mark `docs/frontend-stack-audit.md` as superseded by ADR 0009 and its amendments (banner only).                                                | **Adopt.**                                                                     | Doc edit, no ADR.                                                                      | Owner approval.                                                  | S      | F-16             |
| D-P15 | Remove the `PACKAGE_NAME` wiring imports from `main.ts` and `app/page.tsx`.                                                                    | **Adopt, low priority.**                                                       | None.                                                                                  | Owner approval (touches tests that assert the markers).          | S      | F-13             |
| D-P16 | State single-instance as the supported topology, and list how two instances differ (T-07).                                                     | **Adopt.**                                                                     | Amendment to ADR 0011 (documentation).                                                 | Owner approval.                                                  | S      | F-11             |
| D-P17 | Confirm or correct the case-visibility-by-role assumption (tier1 own cases; tier2 and manager all; admin none).                                | **Owner confirms before Phase 6.**                                             | Amendment to ADR 0007 once confirmed.                                                  | **Owner answer.**                                                | S      | –                |
| D-P18 | Revisit PostgreSQL row-level security in the Phase 7 threat-model review.                                                                      | **Defer; revisit in Phase 7.**                                                 | New ADR only if adopted.                                                               | None now.                                                        | –      | –                |

### Detail for the decisions that carry the most weight

**D-P01, session lock capability.** Without it, every Phase 6 writer is one forgotten call away from the deadlock ADR 0011 reproduced 12 of 12 times. The change is mechanical and contained in `apps/api`. Alternative considered: a lint rule that flags `appendServerEvent` and surface writes outside a function that called `lockSession`; rejected because a syntactic check cannot follow a transaction passed through helpers.

**D-P02, `runs` split.** The recorded rule "no other repository function may leave out the organization filter" and the reaper exception both stay as they are. The change moves the exception behind a type that routes cannot name. It is the smallest change that turns the ADR 0007 "Limits" paragraph into a compile-time fact.

**D-P05, actions and approvals.** The design is in [target architecture T-04](target-architecture.md#t-04-actions-and-approvals-phase-6-a-bounded-idempotent-state-machine-f-05-f-06). Alternatives considered:

- _Execute inside the decision transaction._ Simple for the mock executor, but it holds the session lock and a pooled connection across an external call, and a crash between the call and the commit leaves an executed side effect with no record. Rejected for a design that must outlive the mock.
- _A queue and worker._ PRD 5.4 allows it only if runs must outlive deploys or a connector needs retries; neither is true for the MVP.
- _Chosen:_ claim, execute outside any transaction with the action id as the idempotency key, then finish with a compare-and-set, plus a recovery sweep. It needs one extra status and an idempotent executor port.

**D-P03, Axios.** This is a recorded owner decision and the review does not recommend changing it. The register lists it because the transport now disables most of Axios's own behaviour to restore `fetch` semantics (see F-12), and ADR 0009 records its cost (+20.6 KB gzip on routes that use the client). If the owner wishes to revisit, the minimum evidence to gather is a bundle measurement and a count of the lines in `shared/api-client` that exist only to undo Axios defaults.

## D. Findings to decisions

| Finding                               | Decision(s)                |
| ------------------------------------- | -------------------------- |
| F-01 session lock by convention       | D-P01                      |
| F-02 `runs` hub                       | D-P02                      |
| F-03 reaper reachable from routes     | D-P02                      |
| F-04 services above the HTTP layer    | D-P04                      |
| F-05 idempotency for messages only    | D-P05                      |
| F-06 actions and approvals undesigned | D-P05, D-P06, D-P07, D-P09 |
| F-07 pool not configurable            | D-P10                      |
| F-08 first-load waterfall             | D-P11                      |
| F-09 packaging absent                 | D-P08 (and roadmap M-7)    |
| F-10 evals empty, model unmeasured    | D-P12, D-P13               |
| F-11 single-process assumptions       | D-P16                      |
| F-12 Axios neutralisation             | D-P03                      |
| F-13 Phase 1 wiring leftovers         | D-P15                      |
| F-14 hand-written type duplicates     | D-P02                      |
| F-15 policy tables in contracts       | none (Gate A; noted)       |
| F-16 documentation drift              | D-P14                      |

## E. How an approved proposal is recorded

1. The owner approves by id (for example "D-P01, D-P02, D-P04").
2. Run the `record-decision` skill for each: a new ADR numbered from 0013, or a dated amendment appended to the existing ADR. Accepted ADR text is not edited.
3. Change the enforcing rule and its tests in the same change (CLAUDE.md, authority level 2).
4. Any `contracts`, `catalog` or `renderer` export goes through the `gate-a-review` skill first: list, owner approval, additive only, enum consumers searched, approval recorded.
5. End the task with a `commit-plan` (the owner runs every git command that writes).
