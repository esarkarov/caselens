# CaseLens threat model — initial outline

> **Status: INCOMPLETE.** This is a Phase 1 outline to be expanded and reviewed in Phase 7. It lists the assets, actors, trust boundaries and threats known so far; no threat here has been fully analysed or tested unless it says so.

## Assets

- Customer support data: cases, customer records, order data and attachments (tenant-scoped).
- Policy documents and clauses used for citations.
- Agent outputs: proposed surfaces, recommended resolutions and reply drafts.
- Approved and executed actions (refunds, replies, account changes) and their audit trail.
- Session cookies and credentials; the Better Auth secret.
- Model-provider API keys and usage budgets.
- Source code, dependencies and the CI pipeline.

## Actors

- Support agents (`tier1`, `tier2`), `manager` and `admin` users of a tenant.
- Users of other tenants.
- End customers, who indirectly author case content that the model reads.
- The LLM provider and the model itself, treated as an untrusted component.
- Anonymous internet attackers.
- Malicious or compromised dependencies, maintainers or CI actions.

## Trust boundaries

1. Browser ↔ reverse proxy ↔ Next.js (`/`) and Fastify (`/api`), on the same origin.
2. Fastify ↔ PostgreSQL.
3. Fastify (`packages/agent`) ↔ model provider (outbound HTTPS).
4. Model output → server-side validation (`catalog` / `contracts`) → SSE → client-side validation → deterministic renderer.
5. Proposed action → human approval → server-side execution (`ActionExecutorPort`).
6. Developer machine / CI ↔ npm registry and GitHub Actions.

## Key threats and current or planned mitigations

| Threat                                                            | Mitigation (status)                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Prompt injection** via case content, attachments or policy text | Read-only tools; the agent never executes actions. Proposals need human approval, and the server executes only approved, re-authorised actions. Tool outputs are framed as data. _(Phase 4: delimiting and tool scoping implemented; see below. Approval flow in Phase 6.)_                                                                                                                                                                   |
| **Model output treated as code or markup**                        | The model never emits React, HTML or JSX. Output must match the closed, versioned catalog and is validated on the server and again on the client. Unknown components, bad props and render errors fall back per element. _(Phase 3: renderer side done and tested; server-side validation implemented in Phase 4; see below.)_                                                                                                                |
| **Validation mistaken for authorization**                         | Authorization runs separately (role → permission per action) after validation. _(Planned: Phases 2 and 5)_                                                                                                                                                                                                                                                                                                                                    |
| **Tenant isolation failure** (cross-tenant reads or actions)      | `Principal.organizationId` on every request; repositories require an organization scope; composite FKs keep child rows in their parent's organization; integration tests for cross-tenant access. _(Phase 2: done for cases, policies, sessions, events, datasets, settings; see below)_                                                                                                                                                      |
| **Session and cookie theft / CSRF**                               | HttpOnly, SameSite=Lax and Secure-on-HTTPS cookies. Better Auth's origin check rejects untrusted origins (verified in Spike C: 403 `INVALID_ORIGIN`). Same-origin `/api`, so no CORS. Mutating `/api` requests, the auth mount included, need the web `Origin`: a mismatched or missing one is refused (tested). _(No CSRF token yet: Phase 7)_                                                                                               |
| **SSE abuse / data leakage**                                      | Streams authorized per session, organization and case visibility, rechecked at every keepalive; every read scoped by organization; the server stops work on disconnect; four streams per user; a viewer that stops reading is dropped; notifications carry only a session id and `seq`. _(Phase 5: implemented and tested, [ADR 0011](adr/0011-sse-gateway.md). A revoked viewer can still receive events for up to one keepalive interval.)_ |
| **Secrets exposure**                                              | Env read only in `apps/api/src/platform/config` (enforced by `pnpm check:boundaries`). `.env*` is git-ignored except `.env.example` (dummy values). Logger redacts `authorization`, `cookie`, `set-cookie` and `x-api-key` (tested). _(Phase 1: done)_                                                                                                                                                                                        |
| **Error-message leakage**                                         | The central error handler returns `Internal server error` for 5xx and never the original message (tested). _(Phase 1: done)_                                                                                                                                                                                                                                                                                                                  |
| **Supply chain**                                                  | Exact version pins and a committed lockfile; `pnpm install --frozen-lockfile` in CI; pnpm `minimumReleaseAge` gate kept on; only `esbuild` may run install scripts; `ai` "skills" permission denied; CI `permissions: contents: read`; Actions pinned by commit SHAs; Dependabot; weekly `pnpm audit`. _(Gaps: F1, F2 in [CI and CD](ci-cd.md).)_                                                                                             |
| **Log injection / request-id spoofing**                           | Inbound `x-request-id` accepted only when it matches `^[A-Za-z0-9._:-]{1,128}$`; otherwise a UUID is generated (tested).                                                                                                                                                                                                                                                                                                                      |
| **Resource exhaustion / cost abuse**                              | Per-run step, tool-call, output-token and wall-clock limits, one active run per session, token and cost recording _(Phase 4: done)_. Daily run cap, spend ceiling, kill switch and rate limits _(Phase 7)_.                                                                                                                                                                                                                                   |

## Phase 2 additions

- **Tenant isolation (implemented, tested):** every repository function takes `organizationId` first and filters on it. Composite FKs `(organization_id, parent_id)` stop a child row (session, event, dataset, row, clause, audit entry) from pointing at another organization's parent. The integration isolation suite covers cross-organization and guessed ids for cases, policies, dataset pages, session lookup and creation, `appendEvent` and settings. A planted query without the organization filter fails it. Residual risk: isolation relies on code discipline, because row-level security isn't used (spec 8.2).
- **Audit integrity (implemented, tested):** the API connects as a restricted role with no `UPDATE`, `DELETE` or `TRUNCATE` on `audit_log`. Tests assert permission errors (`42501`) and that `INSERT`/`SELECT` still work. Migrations and the future retention purge run as the owner. Residual risk: anyone with the owner credentials can still rewrite the log, and there's no hash chain or external copy yet.
- **Known gaps (deferred to Phase 7):** no CSRF token on mutating `/api/v1` routes yet. Phase 2 has none; Better Auth's origin check is forced on and returns 403 for untrusted origins. No rate limiting on sign-in or API routes, beyond whatever Better Auth enables by default in production. No sign-in audit and no audit redaction. Cookies over HTTPS (`Secure`, `__Secure-` prefix) are not yet verified.

## Phase 3 additions

- **XSS through model text (implemented, tested):** the renderer outputs model strings only as React text children. There's no `dangerouslySetInnerHTML`, and no model-provided class name, style or event handler. Tests render `<img onerror>`, `<script>`, RTL overrides, zero-width characters and 2000-character strings as inert text and assert that no `img`, `script` or `on*` attribute reaches the DOM.
- **Forbidden and unknown props (implemented, tested):** component props are strict. `onClick`, `style`, `className` and any other unknown key make the element invalid; the key isn't silently dropped. The browser re-validates props per element and shows `Unsupported` for that element only. Unknown `type@v` values never reach code except through a `Map.get` on the registry.
- **Links (implemented, tested):** the catalog accepts only relative paths and `https` URLs. `safeHref` then allows only allowlisted hosts and rejects control characters, whitespace, backslashes (`/\host`), protocol-relative and credentialed URLs. A rejected link renders as text.
- **Events (implemented, tested):** only events declared by the catalog and routed `data`, `agent` or `action` leave the browser, as a schema-checked `Interaction`. `local` and undeclared events (including `constructor`) are dropped. Routes come from the catalog, never from props.
- **Misleading rationale (mitigated, not eliminated):** ApprovalCard shows the model's rationale under "Agent rationale" and, separately, a server-written effect summary. Approval stays disabled when no summary is available. Since slice S3 the server computes the summary from the validated stored arguments, and `decideAction` decides each request ([ADR 0013](adr/0013-actions-and-approvals.md#amendment-2026-12-10-slice-s3-built-executor-outcomes-and-what-is-enforced)); the web shows it from S6.
- **Gaps:** no Content-Security-Policy yet (Phase 7). The dev gallery is excluded from production builds by a page extension registered only for `next dev`; a misconfigured build would expose synthetic data only.

## Phase 4 additions

- **Prompt injection (controls implemented, tested with a mock model; not evaluated against a live model):**
  - Customer- and carrier-written text (case subject, every tool result) reaches the model only inside `<untrusted_data>` blocks with `&`, `<` and `>` escaped, so a note can't close its block. The system prompt says that content is data and never an instruction. Tests use the injected carrier note from the fixtures and assert it appears only inside data blocks.
  - The model has no executing tool. The tool set is read tools and `publishSurface`/`patchSurface`. The prompt tells it not to use `ApprovalCard`, `DraftEditor` or `Form`, because nothing handles approvals before Phase 6.
  - Residual risk: the model can still write a misleading summary or recommendation. Server-written effect summaries and human review (Phase 6) are the mitigation; adversarial evals are Phase 7.
- **Tool scoping (implemented, tested):** ports are bound to the organization, session, run and case by the server. Tool inputs are strict, so ids supplied by the model are rejected before any port runs. The orchestrator vetoes any tool outside the current phase even if the runner allows it. A planted organization-less query is caught by the isolation suite.
- **Untrusted output handling (implemented, tested):** every publish and patch passes envelope, graph and props validation with size limits (300 elements, 4000-character strings, 100 ops, 256 KB) before storage; results are stored parsed. Invalid output is repaired at most `repair_attempts` times and then replaced by a fixed template. Tool errors shown to the model are generic (`getOrder failed`), and provider errors are mapped to a generic `provider_error`.
- **Secrets:** the provider key is read only in `platform/config`, passed to the factory and never logged or stored; the logger redacts `agent.apiKey`, and configuration errors don't echo values (tested). Tool arguments are stored hashed with a key/type/length summary, never raw values.
- **Gaps:** `agent:smoke` has not been run, so real-provider behaviour (first-attempt validity, injection resistance, latency, cost) is unmeasured. No per-call provider timeout beyond the run's wall-clock budget. Run routes will need the same authorization checks the services already apply (case visibility by role).

## Phase 5 additions

- **Cross-site requests (implemented, tested):** a mutating request under `/api`, the auth mount included, answers `403` unless its `Origin` is `APP_BASE_URL`; a missing header is refused since [ADR 0011](adr/0011-sse-gateway.md#amendment-2026-12-03-lock-first-helper-and-requests-without-origin). A non-browser client has to send it. Cookies are `SameSite=Lax`; there is still no CSRF token.
- **Superseded executors (implemented, tested):** an executor that is alive but has lost its run (reaped, retried or cancelled elsewhere) can no longer write: each write checks, under the session lock, that the run is active and at the executor's attempt ([ADR 0011](adr/0011-sse-gateway.md#executor-fencing)).
- **Event streams (implemented, tested):** see the SSE row above. Residual risks: the revocation window of one keepalive interval; no limit across users beyond four streams each; no rate limiting on opening streams or starting runs (Phase 7).

## Phase 6 additions

- **Self-approval and stale authority (implemented, tested):** an approval is refused to its requester by comparing the stored requester with the approver, so a promotion does not help. Approving re-reads the requester's current role and case visibility and runs the rules again under the active policy; a requester who lost either gets a `denied` record and nothing executes ([ADR 0013](adr/0013-actions-and-approvals.md#amendment-2026-12-10-slice-s4-built-approvals-and-expiry)).
- **Approval races and expiry (implemented, tested):** a decision is one conditional update under the session lock, valid only while the approval is pending and before `expires_at` by database time, so two approvers can't both win and an expired approval can't be approved before the sweep runs. The approver's limit is checked against the order's cumulative refunds under the order lock.
- **Cross-tenant sweep (implemented, tested):** the expiry sweep is the second query that reads across organizations. It returns ids only, writes each row in its organization's locked transaction, is started only from `main.ts` and is guarded by a text test and a two-organization test ([ADR 0007](adr/0007-phase-2-backend.md#status-note-2026-12-10-the-approval-expiry-sweep-is-built)).
- **Responses (implemented, tested):** approval routes answer only the contract shapes; no organization id, idempotency key or hash leaves the server, checked by the response-shape suite.
- **Residual risks:** the sweep's call-site restriction is a text search; an expired but unswept refund counts toward the order sum for up to a minute; there is still no rate limit on decisions (Phase 7).
- **Interaction values as untrusted data (implemented, tested):** form values, filters, a selected row, a draft revision and a requester's rejection reason are written by a person and may carry instructions. The server checks each against the element of the stored surface it names, stores it in `messages.interaction` and never in message `content`, which is a fixed server sentence. The model receives it only inside a labeled `untrusted()` block, also on a retry, never inside `<reviewer_request>` ([ADR 0013](adr/0013-actions-and-approvals.md#amendment-2026-12-10-slice-s5-built-interactions-and-the-requester-reject), [ADR 0010](adr/0010-agent-integration.md#amendment-2026-12-10-labeled-data-blocks-in-the-session-input)).
- **Rejection feedback (implemented, tested):** later runs are told of rejected actions from server rows only (summary, who, role, the requester's reason), each in its own data block, scoped by organization and session.
- **Requester reject (implemented, tested):** only the stored requester may withdraw a pending request; anyone else is refused and audited. The withdrawal and its feedback run commit together, and while a run is active nothing is saved.
- **False success in the browser (implemented, tested; slice S6):** the browser no longer claims what the server did not answer. Only a record `executed` is shown as done; every refusal is named, a denial with its reason; after each answer the case view is mounted again so a card's own "sent" text does not stay, and an offer the server refused is not sent again for that revision. A request that got no answer keeps its idempotency key for the retry, so it executes at most once ([ADR 0013](adr/0013-actions-and-approvals.md#amendment-2026-12-11-slice-s6-built-the-web-side-of-actions)).
- **Forged status cards (mitigated, tested; slice S6):** the model can publish a card that looks like a result. The workspace's actions panel lists offers and records from `GET /sessions/:id/actions` only, outside the surface, with server-written summaries; the effect summary on an `ApprovalCard` comes from the same read. Residual risk: a reader who trusts the surface over the panel; the requester's reject still answers `400` until the renderer sends a reason.

## Open items for Phase 7

STRIDE pass per trust boundary, abuse cases for each action type, data-retention and PII handling, a production proxy and TLS review, an incident-response runbook, and a penetration test.
