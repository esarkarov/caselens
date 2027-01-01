# ADR 0014 — Phase 7 security, observability and verification decisions

- Status: Accepted (Phase 7 Step 1, 2026-12-22). Records the owner's decisions D1 to D13 on the Phase 7 Step 1 report, D6b included, and the owner's answers the same day to the points first left open (D6b, the failed sign-in counter, flaky retries in CI). Nothing here is built. Amends [ADR 0009](0009-frontend-stack.md#amendment-2026-12-22-a-nextjs-proxy-for-headers-and-the-csp-nonce), [ADR 0011](0011-sse-gateway.md#amendment-2026-12-22-csrf-token-and-the-organization-lock) and [ADR 0013](0013-actions-and-approvals.md#amendment-2026-12-22-phase-7-decisions-on-refusals-denials-and-stuck-actions).

## Context

PRD 10.1 gives Phase 7 CSP, CSRF, rate limits, cost caps and a kill switch, a secret scan of the web bundle, fault-injection and adversarial suites, traces and a viewer, an eval runner with a report against PRD 9.6, a manual accessibility pass and a threat-model review against PRD 9, ending at Gate C. The Phase 7 Step 1 report (2026-12-22, kept outside the repository) triaged the [backlog](../architecture/phase7-8-backlog.md), found F1 to F9 and S1 to S3, and asked D1 to D13. On 2026-12-22 the owner accepted the report's recommendations with the changes below; they are part of each decision. The slices are in the [roadmap](../architecture/architecture-migration-roadmap.md#phase-7-slices).

## Decision

### D1 CSRF token (P7-S3)

- A signed double-submit token in addition to the `Origin` rule ([ADR 0011 status note](0011-sse-gateway.md#status-note-2026-12-04)). The cookie is readable by the page and holds an HMAC of the session id; `shared/api-client` echoes it in an `x-csrf-token` header; the hook that checks `Origin` checks the token. Sign-in has no session yet and keeps the `Origin` check only.
- **Name.** With an `https` `APP_BASE_URL` the cookie takes the `__Host-` prefix, which requires `Secure`, `Path=/` and no `Domain`. With an `http` base, in local development, it has an unprefixed name. This follows the session cookie, which Better Auth prefixes with `__Secure-` over HTTPS only ([ADR 0005](0005-auth-integration.md)). WebKit may not store a `Secure` cookie on `http://localhost`, and the WebKit project of P7-S13 needs the cookie.
- **Key.** An HMAC key derived for this purpose from the auth secret; the auth secret itself never signs the token. The comparison is constant-time.
- No `contracts` export. This closes the PRD 9.1 gap ("origin check plus token") instead of recording a departure.

### D2 Rate limits (P7-S2)

- **Our own limiter** in `platform/http`, with in-process storage and a bound on the memory it uses; no new dependency. Better Auth's own limiter is turned off explicitly and a test proves it: in production it keys on the client-controlled `x-forwarded-for` or one shared bucket of 3 sign-ins per 10 seconds (report F2).
- **Keys.** Per user after authentication and per organization. Sign-in is keyed per email, normalized before use and never logged, and by one ceiling over all callers. No key is per IP until the proxy is decided in Phase 8: today every request reaches the API through the Next.js rewrite (F9).
- **Sign-in.** The per-email limit counts failed attempts only. The ceiling over all callers exists only to protect the CPU that password hashing uses, so it is high; a low one would let one caller block sign-in for everyone, the failure F2 describes.
- **Answer.** `429 too_many_requests` (an existing `ErrorCode`) with `Retry-After`. The web names a `429` (F8).
- **Starting limits** are settings in `platform/config`, to tune:

| What                                | Limit                                                 |
| ----------------------------------- | ----------------------------------------------------- |
| Sign-in failures per email          | 5 per minute                                          |
| Sign-in, all callers                | 300 per minute                                        |
| Messages and run starts             | 10 per minute per user, 300 per hour per organization |
| Interactions                        | 20 per minute per user                                |
| Action requests                     | 20 per minute per user, 200 per hour per organization |
| Approval decisions                  | 30 per minute per user                                |
| Role changes, attempted by any role | 10 per minute per caller                              |
| Stream opens                        | 30 per minute per user                                |
| Audit, log and usage reads          | 60 per minute per user                                |

### D3 Audit of refusals (P7-S5)

- **Role changes.** The `409` refusals (the last admin, one's own role) and the `403` of a non-admin who tries to change a role write an audit row, because each is an attempted privilege change. The role-change rate limit bounds these rows. `400` and `404` are logged only.
- **Repeated denials (B4).** The rules run first. The stored denial is returned, without a new action row or audit row, only when an identical denial (same actor, action, arguments and reason) is stored in the session and the fresh result has the same reason. A changed role, limit or order is never answered with an old denial. The rate limit bounds the rest.
- **`appendOnce` (B5)** takes an advisory lock on its dedupe key in the same transaction.
- **Sign-in.** A success writes an audit row (PRD 9.4). A failure writes a log line without the email, from P7-S5, and increments a counter, added by P7-S8 with the other server counters; no audit row, because a failed attempt may have no organization and an anonymous caller must not be able to grow an append-only table. PRD 9.4 lists "sign-in" among the audited events and does not name failures.
- **Reads (B7)** of the audit log and usage are logged with the request id; no audit row.
- **Closed case (B23).** A refusal on a closed case is logged only, as other `409`s are.
- **Escalation reason (B14).** The server-written summary includes the reason.

### D4 CSP and security headers (P7-S4)

- Report-only first; enforced once the journeys pass with no violation. The enforced policy is nonce-based: `script-src 'nonce-…' 'strict-dynamic'`, no inline script.
- `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin` on the web and the API (F3).
- The nonce is set by a Next.js request interceptor limited to headers and the nonce ([ADR 0009 amendment](0009-frontend-stack.md#amendment-2026-12-22-a-nextjs-proxy-for-headers-and-the-csp-nonce)).
- P7-S4 runs before the measurements of P7-S11, so it measures the first load itself, before and after its change.

### D5 Actions stuck in `executing` (P7-S10)

Detection and logging now: a log line and a counter for an action `executing` longer than a threshold, and a read-only query that lists them for an operator. The rules of the future sweep are recorded in the [ADR 0013 amendment](0013-actions-and-approvals.md#amendment-2026-12-22-phase-7-decisions-on-refusals-denials-and-stuck-actions). The sweep stays deferred until an executor other than the mock exists (D-15).

### D6 Observability (P7-S1, P7-S7, P7-S8)

- **Fields** on every log line where known: `requestId`, `organizationId`, `userId`, `sessionId`, `runId`, route, status, duration.
- **Never logged:** secrets and cookies, prompts, model output, tool results, case and customer text, interaction values, action arguments, and query parameters. The error handler that logs the whole error of a `5xx`, query values included (F1), is fixed in P7-S1, because customer text can reach the logs today; the rest is P7-S7.
- **Traces.** `@opentelemetry/api` in product code; the SDK and exporter in `platform/tracing`. Spans for run phases, model calls, tools, validation attempts and action decisions. A collector and a viewer in a development-only Docker Compose profile.
- **Counters** only for what the server sees: validity and repair rates, stream reconnects, snapshot reads. No route or contract for client reports.
- Each package goes through `add-dependency`.

### D6b Evals (P7-S9a, P7-S9b, P7-S9c)

- **Live runs are manual only:** on the owner's machine, with the owner's key, a hard token budget and a cost estimate printed before the run. No scheduled run and no repository secret in Phase 7. This departs from PRD 9.5 (_Departures from the PRD_); a scheduled live run with a spend cap is in the [backlog](../architecture/phase7-8-backlog.md#added-by-phase-7-decisions) for Phase 8 (B59).
- **Labels:** Claude Code drafts the expected outcomes; the owner approves them before P7-S9a merges.
- **Slices:** P7-S9a builds the runner, the labeled dataset, deterministic graders, baselines, three repeats and the report on the fake runner; P7-S9b is the first live run; P7-S9c is the judge, calibrated against owner-labeled samples.
- **Pass criteria:** the PRD 9.6 targets, reported with counts, sample size and misses, without significance claims.

### D7 Accessibility and browsers (P7-S13)

axe fails on serious and critical violations on every screen the journeys reach and on the error, not-found and empty states; moderate ones are reported without failing. The screen-reader pass is the owner's, with NVDA on Windows and a written script. Firefox and WebKit run the smoke project and journeys 1 and 2.

### D8 Flaky tests (P7-S14)

Fix the cause. A per-test timeout only with its reason stated in the test, as S11 did for the Gate A tests. No quarantine; Vitest retries stay off. CI keeps one end-to-end retry and lists every test that passed only on retry in the job summary (F4). Nothing fails on a flaky retry, in scheduled runs included.

### D9 Cost caps and kill switch (P7-S6)

- `organization_settings` gains a daily run cap and a monthly spend ceiling by migration, with defaults where a row lacks them (F5).
- **Check.** When a run starts, under the session lock and then an organization-level lock, the server counts the organization's runs today and its `cost_micros` this month. The session lock alone does not protect an organization-wide cap: two sessions could both pass it at once. Lock order: [ADR 0011 amendment](0011-sse-gateway.md#amendment-2026-12-22-csrf-token-and-the-organization-lock).
- **Unknown cost.** With `AGENT_RUNNER=sdk` and no prices set, a run is refused; with the fake runner, cost is zero.
- **Answer.** `429 too_many_requests` with a clear message; no new `ErrorCode`.
- **Kill switch.** One environment setting, read in `platform/config`, makes every run publish the template fallback without calling the model (F7).

### D10 M-9 (P7-S1)

A hidden case and a missing session answer the same `404` message on dataset pages, as D-26 decided.

### D11 Product questions parked in Phase 6

- **a. Policy currency (B42):** limits stay minor units without a currency, and the screen says so. The policies screen already does (`policy-list.tsx`); nothing to build.
- **b. Approve on one's own request (P7-S13):** the approvals screen hides it, with a sentence, when the viewer is the requester. The server rule stays the authority. The self-approval journey then asserts that the control is absent and sends the decision through the API with the same signed-in session, so the `403` `self_approval` is still proven end to end.
- **c. Requester reject of a re-planned card (B21):** kept as it is; an approver can reject it, or it expires.

### D12 Per-commit verification (P7-S1)

The shell guard allows one more form, as narrow as possible: `git archive` of one commit with its output inside the session scratchpad. Everything else stays blocked. The guard's tests cover the allowed form and near misses: another output path, `--remote`, `--exec` and chained commands.

### D13 Audit integrity and row-level security (P7-S12)

- **B11:** audit rows are shipped to an external append-only store in Phase 8; no hash chain.
- **B10:** no row-level security. Isolation stays code discipline, the isolation suites and the planted-query proofs.
- Both are recorded in the P7-S12 threat-model review.

## Departures from the PRD

- **PRD 9.5 evals:** the testing table gives evals as "`packages/evals` with a live model, scheduled". In Phase 7 live runs are manual only (D6b): no repository secret and no unattended spend before Gate C. A scheduled run with a spend cap is Phase 8 (B59).
- **PRD 9.4 counters:** no counter of the `Unsupported` renders the client reports; sequencer resyncs are counted only as snapshot reads the server sees (D6).
- **PRD 9.4 rate limits:** sign-in is limited per email and over all callers, not per organization, which is unknown before sign-in (D2).

## Accepted residual risks

- **Sign-in delay by email.** Someone who knows an email can make five failed attempts a minute and so delay that person's sign-in. It stays until per-IP limits arrive with the proxy in Phase 8 (B49).
- **The sign-in ceiling** can still be filled by one caller who sends 300 attempts a minute; the ceiling bounds the CPU cost, not that.
- **One process.** The limiter counts per process; a second API process would double every limit (B44, Phase 8).
- **Spend ceiling.** It is checked when a run starts, so runs already running can pass it, each by at most its own per-run limits.
- **Stuck actions** stay `executing` until a person acts; Phase 7 only detects them (D5).
- **Audit rows** can be rewritten with the owner's database credentials until the external copy of Phase 8 (D13).
- **Isolation** rests on code and tests, not the database (D13).

## Consequences

- No export of `contracts`, `catalog` or `renderer` is approved or needed: D2 and D9 reuse `too_many_requests`, and new audit types go through the details allowlist in `features/audit`. D11a (ii), D6 (i) and D9 (b), which would each have needed Gate A, were not chosen.
- P7-S6 adds a migration to `organization_settings`.
- New packages (OpenTelemetry) go through `add-dependency` and the release-age gate.
- Nothing enforces these decisions yet. Each slice brings the tests that do, and records what it built here or in the ADR it amends.

## Amendment (2026-12-22): owner answers to the open points

The owner answered the points first left open and had them written into the text above, an in-place edit of the text first committed in `760daff`:

- **D6b** is accepted as (a), manual live runs only. It moved from _Not recorded_ into _Decision_, with the departure from PRD 9.5 under _Departures from the PRD_ and a scheduled live run with a spend cap added to the backlog for Phase 8 (B59).
- **Failed sign-in:** P7-S5 writes the log line, P7-S8 adds the counter (D3).
- **Flaky retries:** the CI summary lists them; nothing fails on a flaky retry in scheduled runs (D8).

## Status note (2026-12-22): P7-S1 built

- **D6, the F1 part.** `describeFailure` in `platform/logging` is the one rule for logging a failure: the error's name, the innermost cause's name, the database or application error code, the constraint and table, schema issue codes and the stack frames with the header cut. It never logs a message: a message, a cause's message, Drizzle's query and parameters, and PostgreSQL's `detail`, `where` and `hint` can each hold case or customer text, and so can the first line of a stack. The error handler (`5xx` and other rejections), readiness, the event feed and stream, the run executor and reaper, the action executor and expiry sweep, the pool error handler, shutdown, the crash handlers and the scripts log through it (a script still prints the message of a `ConfigError` or a `ResetRefusedError`, which names only a setting or a database, to the operator's terminal); the logger also applies it to any `err` or `error` field. The response to the client is unchanged. Tests: `failure-logging.int.test.ts`, which forces real PostgreSQL failures carrying a planted sentence, and `logging.test.ts`. The rest of D6 is P7-S7.
- **D10.** Dataset pages read the session with `getVisibleSession`; the isolation suite asserts one answer for a hidden case, a missing session and another organization's session on every session route.
- **D12.** The shell guard allows `git archive <sha> | tar -x -C <dir>` and `git archive --output=<file> <sha>`, with the directory or file inside the session scratchpad and nothing else on the command line; every other `git archive` stays denied ([hooks and permissions](../claude-code/hooks-and-permissions.md)).
- **Not built:** the boundary rule `api-feature-no-auth-runtime` of roadmap M-3 (backlog B51), which conflicts with four runtime imports of `shownMemberName` from `platform/auth` made in Phase 6.

## Status note (2026-12-22): P7-S1b built

- **D6, F1 extended to the model provider.** The owner's first live smoke run printed a whole provider error, request and response bodies included, outside the logger. The AI SDK call now has its own error callback, and `@caselens/agent` hands the API only a `ProviderFailure` with the status code, the provider's error type and its request id, which `describeFailure` logs ([ADR 0010 amendment](0010-agent-integration.md#amendment-2026-12-22-no-thinking-crosses-a-phase-and-a-provider-error-stays-in-the-package-p7-s1b)). The same amendment records the fix of the run's failure itself.
- **M-3 done.** The owner chose option a of the P7-S1 report: the member-name rule moved to `platform/member-name`, and `api-feature-no-auth-runtime` is enforced ([ADR 0003 status note](0003-boundary-enforcement.md#status-note-2026-12-22-api-feature-no-auth-runtime-built-p7-s1b)).
- **D8 applied.** Two flaky tests had a cause in the test and were fixed without a retry or a looser assertion: `run-routes.int.test.ts` read the run before the executor's first transition, and the gallery's keyboard test acted before the page had hydrated on a cold development server (its one longer wait is explained in the test). The others are in the [backlog](../architecture/phase7-8-backlog.md#closed-in-p7-s1b-2026-12-22).
- **D12 used.** Each P7-S1 commit was checked on its own from `git archive`: install, typecheck and unit tests.

## Status note (2026-12-23): P7-S1c built

- **D6, F1: a diagnosable provider failure without its text.** The owner's second smoke run failed with `400 invalid_request_error`, and the log could not say why. `ProviderFailure` now also carries a reason from a fixed list in `@caselens/agent` (`tool_choice`, `thinking_replay`, `max_tokens`, `thinking`, `sampling`, `schema`, `prefill`, `context_window`, `credit`, `other`), chosen by matching the provider's message; only the list value leaves the package. `describeFailure` logs it, and `agent:smoke` prints status, type, reason and request id ([ADR 0010 amendment](0010-agent-integration.md#amendment-2026-12-23-composing-without-a-forced-tool-call-p7-s1c), which also records the composing fix itself).
- **D8, B62.** The integration suite's connections are bounded: harness pools of 5 (one race test keeps its 20), at most 8 files at once, worst case 67 of 97 non-superuser slots ([backlog](../architecture/phase7-8-backlog.md#closed-in-p7-s1c-2026-12-23)).

## Amendment (2026-12-23): per-user hourly limits (P7-S2)

The owner changed D2 in the P7-S2 task. With only the D2 numbers, one user could use up the organization's whole hourly budget: 10 run starts a minute is 600 an hour against the organization's 300, and 20 action requests a minute is 1,200 against its 200. Two limits are added to the D2 table, and nothing in it is removed:

| What                    | Added limit           |
| ----------------------- | --------------------- |
| Messages and run starts | 100 per hour per user |
| Action requests         | 70 per hour per user  |

They are settings like the others (`RATE_LIMIT_RUN_STARTS_PER_USER_HOUR`, `RATE_LIMIT_ACTION_REQUESTS_PER_USER_HOUR`). A request counts against all of its kind's limits at once or against none. Enforced by `rate-limits.int.test.ts` ("stops one user at their hourly limit and leaves room in the organization for colleagues") and the defaults in `config.test.ts`.

## Status note (2026-12-23): P7-S2 built

- **D2, the limiter.** Our own, in `apps/api/src/platform/rate-limit`, with no new dependency; the owner had allowed `@fastify/rate-limit`, but by its documentation it takes one count per limiter, so a refusal by a second key would leave the first counted, its memory store is an LRU that evicts counters that are still live, and it takes no clock. Fixed windows that start at a key's first counted request. A request is counted against every limit of its kind or, if any refuses, against none. The store is in process behind the `CounterStore` interface, with at most 10,000 keys per limit: when a limit's keys are all live, a new key is refused (`429`, with the wait until the oldest key's window ends) and no key is ever evicted, so a flood of new keys cannot reset a key that is limited. The clock is injected.
- **Where it runs.** A route declares its kind in its Fastify `config`; `authenticate` now runs in `onRequest` instead of `preHandler`, and the limiter hook right after it, so a refused request is answered before its body is parsed and before any transaction, lock or row. Every mutating route has a kind or a recorded reason for having none (`rate-limits.test.ts` fails otherwise): sign-out, run cancel (it acts only on an active or interrupted run, whose start is limited, and a repeat writes nothing) and opening a case's session (created at most once).
- **Limits** (settings in `platform/config`, validated at start, from 1 to 1,000,000):

| Route                                                                          | Key                                  | Default      | Window             | Setting (`RATE_LIMIT_…`)                                                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------ | ------------ | ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `POST /auth/sign-in/email`, failures                                           | HMAC of the trimmed lower-case email | 5            | minute             | `SIGN_IN_FAILURES_PER_EMAIL_MINUTE`                                                                         |
| `POST /auth/sign-in/email`, every attempt                                      | one key for all callers              | 300          | minute             | `SIGN_IN_ATTEMPTS_MINUTE`                                                                                   |
| `POST /sessions/:id/messages`, `POST /runs/:id/retry`                          | user; user; organization             | 10; 100; 300 | minute; hour; hour | `RUN_STARTS_PER_USER_MINUTE`; `RUN_STARTS_PER_USER_HOUR`; `RUN_STARTS_PER_ORGANIZATION_HOUR`                |
| `POST /sessions/:id/interactions`                                              | user                                 | 20           | minute             | `INTERACTIONS_PER_USER_MINUTE`                                                                              |
| `POST /sessions/:id/actions`                                                   | user; user; organization             | 20; 70; 200  | minute; hour; hour | `ACTION_REQUESTS_PER_USER_MINUTE`; `ACTION_REQUESTS_PER_USER_HOUR`; `ACTION_REQUESTS_PER_ORGANIZATION_HOUR` |
| `POST /approvals/:approvalId/decision`                                         | user                                 | 30           | minute             | `APPROVAL_DECISIONS_PER_USER_MINUTE`                                                                        |
| `PATCH /members/:id`, any role                                                 | user                                 | 10           | minute             | `ROLE_CHANGES_PER_USER_MINUTE`                                                                              |
| `GET /sessions/:id/events`                                                     | user                                 | 30           | minute             | `STREAM_OPENS_PER_USER_MINUTE`                                                                              |
| `GET /sessions/:id/log`, `GET /sessions/:id/audit`, `GET /audit`, `GET /usage` | user                                 | 60           | minute             | `READS_PER_USER_MINUTE`                                                                                     |

A user key is the organization id and the user id; an organization key is the organization id, so two organizations never share a count. No key reads a request header.

- **Answer and log.** `429 too_many_requests` in the existing envelope with `Retry-After` in whole seconds, rounded up. The refusal is not logged by the error handler; the limiter logs `rate limit refused a request` with the route, the limit's name, the request id and, after sign-in, the user and organization ids, at most 60 lines a minute, with the number left out in the next line.
- **D2, sign-in (F2).** Better Auth's limiter is off (`rateLimit: { enabled: false }`). `better-auth-limiter.int.test.ts` loads Better Auth with `NODE_ENV=production` and shows that a Better Auth instance without the setting refuses within six attempts while ours lets all six through. The attempt is reserved before Better Auth checks the password and given back only on success, so at most 5 of 20 parallel wrong attempts reach the check. The email key is an HMAC under a key drawn at start, so no key holds or reveals an email; `x-forwarded-for` and every other header are ignored. An unknown email is answered exactly as a known one, limited or not (tested).
- **D2, the web (F8).** A `429` has its own words, with the wait from `Retry-After`, on every screen that can receive one: page loads (`RequestProblem`), workspace commands, run start and retry, approval decisions, role changes and sign-in (the same words for any email). Nothing is shown as done, and queries do not retry a `429`; a refused workspace command keeps its request for the Retry button, with the same idempotency key. A `429` on a stream reconnect closes the browser's `EventSource`; the session stream already reconnects after a closed source, from the last applied event and with its backoff, and a test now walks it through a minute of refused reconnects.
- **Not built here:** the repeated-denial bound (B4) and `appendOnce` (B5), which are P7-S5's. Interactions start runs but count only against their own per-user limit, as D2's table has them, not against the run-start limits ([backlog](../architecture/phase7-8-backlog.md#closed-in-p7-s2-2026-12-23)).

## Amendment (2026-12-23): interactions count against the run-start budgets (P7-S5)

The owner decided B63 in the P7-S5 task. An interaction starts a run, so it also counts against the hourly run-start budgets, per user and per organization, next to its own per-minute limit. This adds to D2's table and the P7-S2 status note; nothing in them is removed:

| Route                             | Key                      | Limits                                                        |
| --------------------------------- | ------------------------ | ------------------------------------------------------------- |
| `POST /sessions/:id/interactions` | user; user; organization | 20 a minute; the run starts' 100 an hour and 300 an hour (D2) |

- **When.** The charge is taken with the others, in the limiter hook after authentication and before the body is read, all or nothing.
- **Given back.** An accepted interaction that starts no run, a repeated `clientEventId` answered with its stored run (`200`), gives the two hourly charges back. A refused interaction (`400`, `404`, `409`) keeps them, as a refused message does.
- **Enforced by** `rate-limits.int.test.ts` (per user, per organization, a refusal before an unreadable body), `interactions.int.test.ts` ("gives the hourly run-start charge back to a replay, which starts no run") and `rate-limit.test.ts` (the charges of the kind).

## Status note (2026-12-23): P7-S5 built

- **D3, refused role changes (B3).** The `409` refusals and a non-admin's `403` write `member.role_change_refused`. A `409` is decided in the locked transaction, which then ends without a write, and its row is appended after it, so no rollback can take the row; it names the member and holds `{reason, from, to}`. A `403` names the organization, not the member id from the path, which nobody has checked, and holds `{reason: 'not_admin', to}`, the role being parsed input. `400` and `404` are logged only. The limiter runs first, so a refused change over the limit writes nothing. Readers see what they see of `member.role_changed`: a manager the details, an admin `{}`.
- **D3, repeated denials (B4) and `appendOnce` (B5).** Recorded in the [ADR 0013 status note](0013-actions-and-approvals.md#status-note-2026-12-23-p7-s5-repeated-denials-appendonce-and-refusals) and, for the lock order, the [ADR 0011 status note](0011-sse-gateway.md#status-note-2026-12-23-the-audit-dedupe-lock-p7-s5).
- **D3, sign-in (B6).** A successful sign-in writes `auth.signed_in`: the user as actor and subject, the organization, the time of the row and the request id; details `{}`. Never the email, address, user agent, cookie or token. The organization is read the way every request reads it: the new session's cookies go through `resolvePrincipal`, which takes the session's active organization, set at creation only for a user with exactly one membership, and requires a product role there. A user with no organization or with several gets no row and a warning line; every later request of that session answers `401`, as before. A failed sign-in writes the line `sign-in failed` with its status and no row; the counter is P7-S8's.
- **Judgment: a failed audit write does not fail the sign-in.** The password check has passed and the session cookie is set; refusing it then would lock a valid user out whenever the audit table cannot be written. The failure is logged as an error through `describeFailure`. Tested with a planted failure.
- **D3, reads (B7) and the closed case (B23).** `GET /audit`, `GET /sessions/:id/audit`, `GET /sessions/:id/log` (which the replay reads) and `GET /usage` write one line, `sensitive read`, with the request id, organization, user and route pattern, after a successful read. An action request on a closed case now logs its own line, as the approval decision and the requester reject did. Neither writes an audit row.
- **Found and fixed: query strings in request logs.** Fastify's `incoming request` line held `req.url` with its query, so a free-text audit filter reached the log on every route, against D6. Request loggers now take a `req` serializer with the path only (`childLoggerFactory` in `app.ts`, `describeRequest` in `platform/logging`); `version` and `remotePort` are no longer logged. The base logger keeps its own fields, so the redaction test is unchanged.
- **D3, escalation (B14).** The summary of `escalateCase` reads `Escalate this case. Reason proposed by the agent, not checked by the server: “…”`, the stored reason on one line and cut to 300 UTF-16 units without splitting a character, within the 500 of `ActionRecord.summary`, which Zod counts in the same units. No export changed. Audit rows carry no summary; the case log and replay show it only to case readers, who already receive the same reason in the stored surface.
- **B64.** The stream cap answers `429` with `Retry-After` equal to the keepalive interval, 15 seconds by default: a slot frees when a stream ends, and a dead connection ends at its next keepalive write. The cap logs its own line, because the error handler leaves rate-limit refusals to their source.

## Status note (2026-12-23): P7-S3 built (D1)

- **Token.** `<random>.<mac>`: 32 random bytes and an HMAC-SHA256 over that part, a dot and the Better Auth session id, both in base64url. The key is derived with HKDF-SHA256 from the auth secret and the fixed label `caselens csrf token v1`; the secret never signs. Both comparisons, header with cookie and MAC with MAC, are constant-time. The token holds nothing of the user and no session token. Code: `apps/api/src/platform/auth/csrf.ts`.
- **Cookie.** `caselens-csrf` with a local `http` base, `__Host-caselens-csrf` with `Secure` with an `https` base; always `Path=/`, `SameSite=Lax`, no `Domain`, no `HttpOnly`. The server reads only the name of its own base. Lifetime: `Max-Age` until the session's `expiresAt` when issued, which at sign-in equals the session cookie's `Max-Age` (tested within 2 s).
- **Issued** at a `2xx` sign-in, for the new session, and by `GET /me` when the request has no cookie valid for its session; a valid one is not set again. **Cleared** by sign-out.
- **Checked** on every mutating route behind `authenticate`, by a hook of that scope, so a route registered there cannot leave it out; and on sign-out when the request has a session. Sign-in keeps the `Origin` check only. `src/csrf.test.ts` lists every mutating route and fails when one is added without an entry; it sends each without and with the token.
- **Hook order and answers** for a mutating `/api` request: `Origin` (`403 forbidden`, "Origin not allowed") → `authenticate` (`401 unauthenticated`) → token (`403 forbidden`, "The request could not be verified. Reload the page and try again.", whatever part failed) → limiter (`429`) → body (`400`) → route. A refused token stores nothing and uses none of the caller's budget. Its line, `csrf token refused a request`, goes through the bounded refusal log the limiter uses (now `createRefusalLog` in `platform/logging`, one instance each), with the route pattern, the user, the organization and `reason` (`missing`, `mismatch`, `invalid`), never a value; the error handler does not log it again. `x-csrf-token` is redacted; the cookie was already, under `cookie` and `set-cookie`.
- **Web.** `shared/api-client` reads the cookie when each mutation is sent, so a sign-in in another tab is used by the next request; it sends the header only on its own `/api/v1` requests, asks `GET /me` once when the cookie is missing (not for sign-in), and never sends a refused request again. Each screen names a token refusal with its own words to reload the page.
- **Difference from D1's wording.** D1 has "the hook that checks `Origin` checks the token". The `Origin` hook runs for every request before authentication and has no session to check against, so the token has its own hook right after `authenticate`, in the order the P7-S3 task set: `Origin`, authentication, token, limiter, body. The rule is the same; only the hook differs.
- **What it adds** beyond the `Origin` rule and `SameSite=Lax`: a forged request needs a value that only our own page can read and that is bound to the victim's session, so a sibling origin on the same site (where `SameSite` does not apply), a missing or rewritten `Origin` from an odd client or proxy, or a cookie set by another subdomain on `http` cannot pass. **What it does not protect against:** a script running in our own page reads the cookie and sends the header like the app does, so XSS defeats it (CSP is P7-S4's); a stolen session cookie used outside a browser can ask `GET /me` for a token; a page of our own origin is trusted.
- **Writes on `GET`.** No product `GET` route writes. Better Auth's `getSession`, which `authenticate` calls on every request, moves the session's `expiresAt` forward once a day of its age has passed (`updateAge`), so a `GET` can extend the caller's own session. Proposal: keep it; it is Better Auth's sliding expiry, it changes only the caller's session, and a token cookie that then ends before the session is issued again by `GET /me`, which the web asks when the cookie is missing. Not changed here.
- **Not proven locally:** a real `https` deployment (the `__Host-` and `Secure` cookie is proven through `inject` with an `https` base), WebKit (P7-S13), and a browser session with Better Auth's "don't remember me", which the web does not use: the token cookie then outlives the browser session cookie, harmlessly.

## Status note (2026-12-24): P7-S4 built (D4)

- **Page policy, enforced** on every document by `apps/web/src/proxy.ts` with a new nonce of 16 random bytes per request (policy and nonce in `src/content-security-policy.ts`):

  ```text
  default-src 'self'; script-src 'nonce-<n>' 'strict-dynamic'; style-src 'self' 'nonce-<n>'; connect-src 'self'; img-src 'none'; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  ```

  `img-src` and `font-src` are `'none'` because the app loads no image or font. No `style-src-attr` was needed: no component renders an inline style attribute. Under `next dev` only: `'unsafe-eval'` in `script-src`, `style-src 'self' 'unsafe-inline'` and `font-src 'self'` (the overlay). `next.config.ts` sets `compiler.defineServer.CASELENS_DEVELOPMENT_SERVER` from the phase, so a production build folds the additions away; the compiled proxy holds none of them, and the proxy file reads no environment variable. A `Content-Security-Policy` or `-Report-Only` header sent by the client is removed before the render, because Next.js takes its nonce from either.

- **Fixed web headers** (`next.config.ts`, every path but `/api/`, static files and `404` included): `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` with 19 features off (`accelerometer`, `autoplay`, `camera`, `display-capture`, `encrypted-media`, `fullscreen`, `geolocation`, `gyroscope`, `hid`, `magnetometer`, `microphone`, `midi`, `payment`, `picture-in-picture`, `publickey-credentials-get`, `screen-wake-lock`, `serial`, `usb`, `xr-spatial-tracking`; the app uses none).
- **API headers** on every answer, errors, `404`, `429` and the stream included (`platform/http` `SECURITY_HEADERS`, first `onRequest` hook): `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Cache-Control: no-store`; the stream keeps its own `no-cache, no-transform`. Through the web's address the stream carries the API's policy and no `X-Frame-Options`, which shows neither the proxy nor the web headers touched it.
- **Report-only first.** Three full e2e runs with the policy report-only, every page of every journey, the run tests, smoke and the gallery, collecting `securitypolicyviolation` events in every browser context:

  | Violation                               | Where                                       | Cause                                                                   | Fixed at the source                                                                                              |
  | --------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
  | `script-src` `eval`, 325 reports        | `/sign-in`, `/cases`, workspaces            | Zod 4 probes `new Function` and compiles parsers with it                | `src/instrumentation-client.ts` sets Zod's shared `jitless` before any schema is built; Zod then skips the probe |
  | `style-src-elem` inline, 7 reports      | `/approvals`, `/settings` (a dialog opened) | Radix `Dialog`'s scroll lock (`react-style-singleton`) adds a `<style>` | the same file sets `__webpack_nonce__`, which `get-nonce` reads, to the nonce Next.js put on its own scripts     |
  | `font-src`, 16 reports, `next dev` only | `/`, `/dev/components`                      | the development overlay loads its own fonts from `/__nextjs_font/`      | `font-src 'self'` added under `next dev` only                                                                    |

  Then enforced: zero violations on every e2e test, which now fails on any.

- **Rendering.** The root layout awaits `connection()`, so every page renders per request (Next.js stamps the nonce only then) and every document is `private, no-cache, no-store`. Pages that became dynamic: `/`, `/_not-found`, `/approvals`, `/audit`, `/cases`, `/policies`, `/settings`, `/sign-in`, `/usage`; `/cases/[caseId]` and `/cases/[caseId]/log` already were. No document with a nonce is stored and served again.
- **Measured** (F.2 first load: gzip-9 sum of every `<script src>`; document time: 50 GETs per page after 3 warm-ups against `next start`, three series, median of each series with the range over all three):

  | Page           | Before: rendering | Before: document, ms     | Before: first load | After: rendering | After: document, ms     | After: first load |
  | -------------- | ----------------- | ------------------------ | ------------------ | ---------------- | ----------------------- | ----------------- |
  | Sign-in        | static            | 1.5, 1.4, 1.2 (1.1–4.2)  | 248.1 KB           | dynamic          | 4.9, 4.0, 3.6 (3.0–7.6) | 248.2 KB          |
  | Case list      | static            | 1.4, 1.2, 1.3 (1.0–2.1)  | 251.3 KB           | dynamic          | 4.7, 4.1, 3.9 (3.4–7.5) | 251.5 KB          |
  | Case workspace | dynamic           | 4.9, 4.3, 3.9 (3.4–11.4) | 297.4 KB           | dynamic          | 4.7, 4.0, 4.1 (3.5–7.4) | 297.6 KB          |

  The two pages that became dynamic take about 3 ms more each (about three times as long, on a local server); the workspace is unchanged. The first load grows by 0.1 to 0.2 KB gzip, the instrumentation file.

- **Check.** `web-proxy-headers-only` (dependency-cruiser) lets the proxy and its policy module reach only `next`; the ESLint block `caselens/web-proxy` refuses `redirect`, `rewrite`, `json`, a new response, `fetch` and `cookies` there. This is the check the ADR 0009 amendment asked for.
- **Session cookie (B9).** With an `https` base: `__Secure-better-auth.session_token`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`; with the local `http` base: unprefixed, `HttpOnly`, `SameSite=Lax`, no `Secure`, no `Domain` (`session-cookie.int.test.ts`). Behind a real proxy and TLS: Phase 8.
- **Not built.** No reporting endpoint (`report-to`): violations are seen only in the browser and in the e2e tests. No HSTS: the proxy of Phase 8 sends it (backlog).
- **Differences from the task.** The gallery exists only under `next dev`, so it was checked with the development policy, not on a production build. The error page is reached by a render error in the browser (the usage screen under a clock past year 9999), so its document is the `200` of `/usage`; no server path throws. The proxy's policy lives in its own module next to it, which the rule above covers with the proxy.
- **Not proven locally:** browsers other than Chromium (P7-S13); a real `https` deployment and a CDN in front of the app.

## Status note (2026-12-24): P7-S6 built (D9)

- **The recorded cost.** `cost_micros` = (input tokens × input price + output tokens × output price) / 1,000,000, in integer arithmetic (`bigint`), rounded half up to a whole micro-unit (`estimateCostMicros` in `@caselens/agent`). Input is the provider's total with cached reads and writes; output is its total with thinking tokens (`@ai-sdk/anthropic` reports both that way; CaseLens sends no cache markers, so the cached parts are zero today). The prices are micro-units of whatever currency they are written in, per million tokens ([runbook](../runbook.md#agent-runs)). The owner's live run of 2026-12-24, 53,111 input and 2,183 output tokens at 2 and 10 US dollars per million, gives 128,052 (tested). Each model response's usage is now reported when the provider finishes it, before its tool calls run, and written into the run after every step, so a run stopped during a tool call, and a run the reaper takes over, keep the tokens already known.
- **Run endings and what they record:**

  | Ending                           | Status, error                                 | Tokens and cost recorded                                                                                                                        |
  | -------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
  | Surface accepted                 | `awaiting_user`                               | every response                                                                                                                                  |
  | Repairs spent                    | `failed surface_invalid`                      | every response; fallback published                                                                                                              |
  | Step, tool-call or output budget | `failed budget_exceeded`                      | every response, the crossing one included                                                                                                       |
  | Provider error                   | `failed provider_error`                       | every finished response; the failing request reports no usage                                                                                   |
  | Tool failure, unexpected error   | `failed tool_failed`, `failed internal_error` | every finished response                                                                                                                         |
  | Cancelled, timed out             | `cancelled`, `failed timeout`                 | every finished response; a response still streaming when stopped has no usage yet and is not counted (the provider may bill its partial output) |
  | Shutdown                         | `interrupted`                                 | as cancelled                                                                                                                                    |
  | Reaper (process gone)            | `interrupted`                                 | what the last step wrote; nothing after it is known                                                                                             |
  | Superseded executor              | none of its own                               | its writes are refused; the run's row keeps what was written while it held the run                                                              |
  | Kill switch                      | `awaiting_user`                               | 0 tokens, cost 0                                                                                                                                |

  A retry adds the new attempt's tokens to the stored ones.

- **Caps.** `organization_settings.daily_run_cap` (integer, default 200) and `monthly_spend_ceiling_micros` (bigint, default 50,000,000), `NOT NULL` with defaults and `>= 0` checks (migration `0009_run_caps`); the defaults are `RUN_CAP_DEFAULTS` in `@caselens/db`, used by the columns and for an organization without a row. Every run start, message, interaction and retry, checks both in its locked transaction: after the session lock, `pg_advisory_xact_lock(hashtextextended('run starts <organizationId>', 0))`, then the runs started this UTC day and the costs of runs started this UTC month, both filtered by organization. A replay is looked up first and returned without a check. A refusal throws inside the transaction, so no message, interaction, action change or run is stored. Answer: `429 too_many_requests` with a fixed message naming the cap and no amount, and `Retry-After` until the next UTC day or month; one line `run start refused: an organization cap is reached` through the bounded refusal log, no audit row. Zero stops every start.
- **Judgment: a retry is checked but not counted.** A retry continues its run in the same row, so the day's count does not grow; at the cap it is refused like any start.
- **Unknown cost.** With `AGENT_RUNNER=sdk`, no prices and the kill switch off, the API logs one line at start and answers every run start `503 service_unavailable` ("Runs cannot start: the server cannot count what a run costs…") with a bounded line (`reason: prices_not_set`), before anything is stored. D9 says "a run is refused" without a status; `429` would tell the client to wait, which does not help. The fake runner records 0 with or without prices. A past run without a cost counts as zero; the start and refusal lines carry how many there are this month.
- **Overshoot.** The ceiling is checked at the start only. With the default budgets one attempt makes at most 12 model calls and at most 15,999 output tokens (8,000, plus one response that crosses the budget, which a call can make up to the 8,000 left when its phase began); input is not budgeted and each call sends at most the model's context window. At 2 and 10 dollars per million and a 200,000-token window (an assumption, not checked against the provider) one attempt costs at most 12 × 200,000 × 2 + 15,999 × 10 = 4,959,990 micros; the measured run above cost 128,052. The ceiling can be passed by that much for every run active when it is reached, and by a retry of a run started below it. The 120-second wall clock bounds it further.
- **Kill switch (F7).** `AGENT_KILL_SWITCH=on|off` in `platform/config`, read at start. With it on: no runner session is created and no request leaves for the provider; `AGENT_RUNNER=sdk` needs no model or key; a run enters `gathering`, writes "The AI model is switched off on this server, so this view was made from the case facts without it. No analysis or proposed actions are included." as its text and agent message, publishes the template fallback (the case facts), ends `awaiting_user` with cost 0, and counts toward the daily cap. One `warn` line at start. A change needs a restart; the shutdown ends active runs `interrupted`, and a retry after it runs under the new setting. No export of `contracts`, `catalog` or `renderer` changed: the fallback's own notice still reads "The assistant could not build a tailored view…", and the sentence above says why.
- **Web.** A cap refusal reads differently from a short limit: "Not started: your organization has reached its daily limit of agent runs, so no run was started. Runs can start again on 25 December 2026 at 00:00 UTC." (the monthly one names the spending limit), from `Retry-After`, on the question form, the retry button and every agent-routed card. The web recognises the API's two fixed messages, as it does the CSRF refusal.
- **Scripts.** `agent:smoke` and `agent:run-fake` already went through the runs service, not the route; they now pass the same cost policy, so the caps, the unknown-cost refusal and the kill switch apply, and the smoke run prints a refusal and the cost in micros when prices are set. They skip the HTTP rate limits, as before.
- **Not built:** a screen or route to change the caps (the runbook gives the SQL); spend alerts at the provider, which PRD 9.4 puts at the provider and which are the owner's to set.

## Status note (2026-12-24): `font-src 'self'` for self-hosted fonts (D4, UI milestone M10)

**By the owner, through the M10 prompt.** The app now serves two font families from its own origin (Schibsted Grotesk, IBM Plex Mono, both OFL, through `next/font/local`), so the enforced policy changes `font-src 'none'` to `font-src 'self'`. Nothing else in the policy changes; `script-src` and `style-src` are as in the P7-S4 note. This updates "`img-src` and `font-src` are `'none'`" in that note. The `next dev` additions no longer need their own `font-src`.

- **Production policy now:** `default-src 'self'; script-src 'nonce-<n>' 'strict-dynamic'; style-src 'self' 'nonce-<n>'; connect-src 'self'; img-src 'none'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
- **Checked:** the whole string in `apps/web/src/content-security-policy.test.ts` and `tests/e2e/src/policy.spec.ts`; the font files come from `/_next/static/media/` with `Cache-Control: public, max-age=31536000, immutable` and no request leaves the origin (`tests/e2e/src/appearance.spec.ts`); with the font files blocked, pages stay readable and an action can be approved.
- **Limit:** the files hold Latin-1 only. Letters such as ş, ğ and ə show in the fallback font (backlog).

## Amendment (2026-12-25): the development gallery is removed

The owner does not use it, so `/dev/components` no longer exists under `next dev` either; the development policy is unchanged, and the gallery rows above are history.

## Status note (2026-12-27): no Recharts on the usage page (UI milestone M16)

**By the owner, through the M16 prompt.** Recharts is not adopted for `/usage`: it needs about 100 KB gzip for one chart, and its inline styles conflict with the page policy above, which stays unchanged. The cost per day is our own SVG, with no inline style (`apps/web/src/features/usage/components/cost-chart.tsx`; `tests/e2e/src/records.shell.spec.ts` sees no policy violation).

## Amendment (2026-12-27): model prices are in US dollars (B121)

**By the owner.** `AGENT_PRICE_INPUT_MICROS_PER_MTOK` and `AGENT_PRICE_OUTPUT_MICROS_PER_MTOK` are always in US dollars: millionths of a dollar per million tokens. So `cost_micros` and `monthly_spend_ceiling_micros`, which are in the unit of the prices, are millionths of a US dollar. This replaces "whatever currency they are written in" in the P7-S6 note above, and "price units" for `/usage` in [ADR 0013](0013-actions-and-approvals.md).

- **The screen.** `/usage` writes "0.86 USD" and "less than 0.01 USD" and names USD in the chart. A sum that a run without a recorded cost is part of reads "Not complete", which replaces "Cost not available for some runs" in ADR 0013.
- **No new setting and no API field.** The web writes "USD" itself (`apps/web/src/features/usage/usage-cost.ts`).
- **Not enforced.** The API cannot tell the currency of a number. An operator who sets a price in another currency gets a wrong cost and a wrong ceiling; `.env.example`, the README and the [runbook](../runbook.md#agent-runs) say to convert it first.

## Amendment (2027-01-01): active runs reserve their worst case, and input has a budget (D9, B70, B72)

**By the owner, through the P7-S7 task.** This replaces the check of the monthly ceiling in D9 and in the P7-S6 note: a run start no longer counts only the recorded `cost_micros`.

- **Input budget.** `organization_settings.run_max_input_tokens` (integer, default 200,000, `> 0`; migration `0010_run_input_budget`) limits the input tokens of one attempt. Before every model request, the tokens used so far plus the size of the previous request must not pass it; otherwise the request is not sent and the run ends `failed budget_exceeded`. The value is stored in `runs.budgets` as `maxInputTokens`, so a retry keeps the budget of its run.
- **Reservation.** Under the organization lock, the month's spend is the recorded cost of the ended runs started this UTC month plus the worst case of every active run, whenever it started. The new attempt's own worst case must fit beside them. A retry is checked the same way. Once a run is no longer active, its recorded cost counts instead.
- **Worst case of an attempt** = input budget × input price + (2 × output budget − 1) × output price. Output can reach almost twice its budget, because a response may start one token below it.
- **Nothing is reserved** with the fake runner and with the kill switch on.

## Status note (2027-01-01): P7-S7a built, and a correction of the overshoot above

- **Correction.** The P7-S6 note assumes a context window of 200,000 tokens. The model in use allows 1,000,000 (by the owner, not checked against the provider here). Without an input budget one attempt could therefore cost up to 12 × 1,000,000 × 2 + 15,999 × 10 = 24,159,990 micros, about five times the 4,959,990 written there.
- **Now, at 2 and 10 dollars per million tokens with the default settings:** one attempt reserves 200,000 × 2 + 15,999 × 10 = 559,990 micros (0.56 dollars). Under the default ceiling of 50,000,000 at most 89 runs are active at once. A ceiling below 559,990 lets no run of the real model start.
- **How far the ceiling can still be passed.** Two ways are left:
  - _The last request._ Its size is known only afterwards. It can be larger than the one before it by what the response and its lookups added: at most about 8,000 tokens of output and 20 lookups of about 16,000 characters, roughly 88,000 tokens or 0.18 dollars for each active run. With the highest number of active runs, 89, that is 89 × 176,000 = 15,664,000 micros, about 15.7 dollars above the ceiling of 50. **By the owner (2027-01-01): accepted for now.** This is an estimate at four characters per token. The first request of an attempt has nothing before it and is always sent.
  - _A response that was stopped while it was streaming_ reports no usage (B73), so a cancelled, timed out or interrupted run can record less than the provider bills.
- **No new column on `runs`.** The worst case follows from the stored budgets and the prices. The recorded cost does not say which part came from earlier attempts, so an active retried run counts with all of its recorded cost plus a whole attempt: too much while it runs, never too little.
- **One statement reads ended and active runs together** (`readSpend`). A run takes no organization lock when it ends, so with two statements it could be missing from both.
- **Interrupted runs.** A run whose process is gone holds its reservation until the reaper marks it `interrupted`: with the default settings about 45 seconds after its last heartbeat.
- **Runs from before the migration** have no `maxInputTokens`. They count, and are retried, with 200,000.
- **A retry of a run that started in an earlier month** is checked against this month, but its cost stays in the month in which the run started, as before (B154).
- **The refusal line** has `reservingRuns`, the number of active runs, when a reservation counted. No amount is logged.
- **The message for a refusal caused by reservations is not true (B153).** By the owner (2027-01-01), approved and not built yet: "Not started: other agent runs are still working, and together they could reach this month's spending limit. Try again when one of them has finished.", with a short `Retry-After`. The web knows the message before the API sends it.
- **Gate A, approved by the owner (2027-01-01), not built yet (B122):** two optional fields on the usage rows and the totals. `runsWithoutCost` gives "Not complete: 2 of 14 runs have no recorded cost"; `testRuns`, the runs of the fake runner, gives "0.00 USD (test runs, no model was called)". Both only add, and the web accepts them before the API sends them.
- **No trimming (B101, closed by the owner, 2027-01-01).** The input budget is enough; nothing is left out of what the model reads to stay within it.
- **Tests.** `caps.test.ts` (the numbers above), `run-caps.int.test.ts` ("the reservation of active runs"), `sdk-runner.test.ts`, `sdk-runs.int.test.ts`, `runs.int.test.ts` (the input budget) and `migration.int.test.ts` (from empty, and from 0009 with a row).

## Status note (2027-01-02): P7-S7b built (D6, S1, B60, B61, B126)

Logging and readiness. Traces and counters of D6 stay with P7-S8.

- **Fields.** `platform/logging/log-fields.ts` defines the names once. A line of a request has `requestId` and `route`, and `organizationId`, `userId`, `sessionId` and `runId` from when the request knows them; the finished line adds `status` and `durationMs`. A line of a run has `runId`, `sessionId`, `organizationId` and the `requestId` that started or retried it. Every other line has a fixed `component`. An `AsyncLocalStorage` scope adds them, so a service passes no logger around.
- **`route` is the method and the pattern**, such as `GET /api/v1/sessions/:id`. The path as sent is no longer in any line, which goes further than the P7-S5 note, where only the query was left out. A path without a route is `GET (no route)`.
- **Fewer lines.** `incoming request` and a successful health check are `debug`. A stream writes one line on open and one on close, with `reason` and `durationMs`.
- **The never-log list** of D6, in the code's own terms, stands in the [logging README](../../apps/api/src/platform/logging/README.md) and above `createLogger`.
- **Outputs that were not the logger.** A failed start that is not a configuration error prints the name, code and stack, without the message (B60). The AI SDK's global warning logger is off; the kind of a warning becomes a line (B61, [ADR 0010 note](0010-agent-integration.md#status-note-2027-01-02-a-warning-of-the-sdk-reaches-the-log-as-a-code-p7-s7b)). Found on the way: Better Auth printed whole errors, query and email possible, to the console, and some of Fastify's own lines held an error message or a URL. Both now write fixed texts.
- **Readiness.** `/readyz` also answers `503 service_unavailable` once the event feed has been down for more than 15 seconds (`EVENT_FEED_DOWN_LIMIT_MS`). A shorter loss is normal: the feed reconnects, and open streams read the log again. The limit is fixed, not a setting. `/healthz` still checks nothing. Neither names a version, a host or an error.
- **Sweeps.** `platform/sweep` runs the reaper and the approval expiry. Its `stop` waits for the pass still running, so no pass meets a closed pool (B126).
- **Tests.** `log-leaks.int.test.ts` plants a sentence in each place a text can enter, drives a case through the real API at level `trace`, and finds none of them in the log, `stdout`, `stderr` or the console. Also `logging.test.ts`, `app.test.ts`, `server.test.ts`, `sweep.test.ts`, `event-stream.int.test.ts` and `approvals.int.test.ts`.
- **Phase 8:** how long logs are kept, and sending them from the host to a store. The API only writes to `stdout`.

## Status note (2027-01-02): a refusal because of other runs, and what a usage cost covers (B153, B122)

Both were approved and "not built yet" in the amendment of 2027-01-01. They are built.

- **When only other runs stand in the way.** The daily cap is checked first. Then the new attempt's worst case must fit beside the worst case of every active run. If it does not, but would fit beside what the month has really cost so far, the cost of active runs included, the answer is `429 too_many_requests` with the reason `other_runs_active`. Otherwise it is the message of the ceiling, as before. A retry follows the same rule (`spendRefusal` in `runs/caps.ts`).
- **The words.** "Other agent runs are still working, and together they could reach this month's spending limit. Try again when one of them has finished." They name no amount, like the other two.
- **`Retry-After` is always 30 seconds.** It does not say when another person's run ends, and the page shows no time. The web knows the refusal by its reason, never by its text.
- **The log line** stays `run start refused: an organization cap is reached` with `cap: monthly_spend`, and gains `reason: other_runs_active`.
- **`runsWithoutCost`** counts the runs without a stored cost in a row and in the totals.
- **`testRuns`** counts only runs that surely called no model: stored with the fake runner's model, never retried, and with no cost above zero. A retry keeps the stored model but may run on a real one, and fake runs had a price until P7-S6. So the count can be too low, never too high. A run with the kill switch on is not a test run.
- **Enforcement.** `caps.test.ts`, `run-caps.int.test.ts` and `usage.int.test.ts`.

**Screen reader.** The pass that this ADR gives to the owner was not done, and the owner decided on 2027-01-02 that it is not needed for now ([owner checks](../architecture/phase6-owner-checks.md#6-manual-checks-by-the-owner-recorded-2027-01-02)).
