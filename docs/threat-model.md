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

| Threat                                                            | Mitigation (status)                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Prompt injection** via case content, attachments or policy text | Read-only tools; the agent never executes actions. Proposals need human approval, and the server executes only approved, re-authorised actions. Tool outputs are framed as data. _(Planned: Phases 4–5)_                                                                                                                                          |
| **Model output treated as code or markup**                        | The model never emits React, HTML or JSX. Output must match the closed, versioned catalog and is validated on the server and again on the client. Unknown components, bad props and render errors fall back per element. _(Phase 3: renderer side done and tested; server-side validation runs in Phase 4. See below.)_                           |
| **Validation mistaken for authorization**                         | Authorization runs separately (role → permission per action) after validation. _(Planned: Phases 2 and 5)_                                                                                                                                                                                                                                        |
| **Tenant isolation failure** (cross-tenant reads or actions)      | `Principal.organizationId` on every request; repositories require an organization scope; composite FKs keep child rows in their parent's organization; integration tests for cross-tenant access. _(Phase 2: done for cases, policies, sessions, events, datasets, settings; see below)_                                                          |
| **Session and cookie theft / CSRF**                               | HttpOnly, SameSite=Lax and Secure-on-HTTPS cookies. Better Auth's origin check rejects untrusted origins (verified in Spike C: 403 `INVALID_ORIGIN`). Same-origin `/api`, so no CORS. _(Partly verified in a spike)_                                                                                                                              |
| **SSE abuse / data leakage**                                      | Streams authorised per run and tenant; `Last-Event-ID` resume scoped to the run; server stops work on disconnect (verified in Spike D); connection limits. _(Planned: Phase 3)_                                                                                                                                                                   |
| **Secrets exposure**                                              | Env read only in `apps/api/src/platform/config` (enforced by `pnpm check:boundaries`). `.env*` is git-ignored except `.env.example` (dummy values). Logger redacts `authorization`, `cookie`, `set-cookie` and `x-api-key` (tested). _(Phase 1: done)_                                                                                            |
| **Error-message leakage**                                         | The central error handler returns `Internal server error` for 5xx and never the original message (tested). _(Phase 1: done)_                                                                                                                                                                                                                      |
| **Supply chain**                                                  | Exact version pins and a committed lockfile; `pnpm install --frozen-lockfile` in CI; pnpm `minimumReleaseAge` gate kept on; only `esbuild` may run install scripts; `ai` "skills" permission denied; CI `permissions: contents: read`; GitHub Actions pinned to major tags. _(Phase 1: done. Future: pin actions by SHA, add dependency review.)_ |
| **Log injection / request-id spoofing**                           | Inbound `x-request-id` accepted only when it matches `^[A-Za-z0-9._:-]{1,128}$`; otherwise a UUID is generated (tested).                                                                                                                                                                                                                          |
| **Resource exhaustion / cost abuse**                              | Step and token limits per run, usage accounting and rate limits. _(Planned: Phases 4 and 6)_                                                                                                                                                                                                                                                      |

## Phase 2 additions

- **Tenant isolation (implemented, tested):** every repository function takes `organizationId` first and filters on it. Composite FKs `(organization_id, parent_id)` stop a child row (session, event, dataset, row, clause, audit entry) from pointing at another organization's parent. The integration isolation suite covers cross-organization and guessed ids for cases, policies, dataset pages, session lookup and creation, `appendEvent` and settings. A planted query without the organization filter fails it. Residual risk: isolation relies on code discipline, because row-level security isn't used (spec 8.2).
- **Audit integrity (implemented, tested):** the API connects as a restricted role with no `UPDATE`, `DELETE` or `TRUNCATE` on `audit_log`. Tests assert permission errors (`42501`) and that `INSERT`/`SELECT` still work. Migrations and the future retention purge run as the owner. Residual risk: anyone with the owner credentials can still rewrite the log, and there's no hash chain or external copy yet.
- **Known gaps (deferred to Phase 7):** no CSRF token on mutating `/api/v1` routes yet. Phase 2 has none; Better Auth's origin check is forced on and returns 403 for untrusted origins. No rate limiting on sign-in or API routes, beyond whatever Better Auth enables by default in production. No sign-in audit and no audit redaction. Cookies over HTTPS (`Secure`, `__Secure-` prefix) are not yet verified.

## Phase 3 additions

- **XSS through model text (implemented, tested):** the renderer outputs model strings only as React text children. There's no `dangerouslySetInnerHTML`, and no model-provided class name, style or event handler. Tests render `<img onerror>`, `<script>`, RTL overrides, zero-width characters and 2000-character strings as inert text and assert that no `img`, `script` or `on*` attribute reaches the DOM.
- **Forbidden and unknown props (implemented, tested):** component props are strict. `onClick`, `style`, `className` and any other unknown key make the element invalid; the key isn't silently dropped. The browser re-validates props per element and shows `Unsupported` for that element only. Unknown `type@v` values never reach code except through a `Map.get` on the registry.
- **Links (implemented, tested):** the catalog accepts only relative paths and `https` URLs. `safeHref` then allows only allowlisted hosts and rejects control characters, whitespace, backslashes (`/\host`), protocol-relative and credentialed URLs. A rejected link renders as text.
- **Events (implemented, tested):** only events declared by the catalog and routed `data`, `agent` or `action` leave the browser, as a schema-checked `Interaction`. `local` and undeclared events (including `constructor`) are dropped. Routes come from the catalog, never from props.
- **Misleading rationale (mitigated, not eliminated):** ApprovalCard shows the model's rationale under "Agent rationale" and, separately, a server-written effect summary. Approval stays disabled when no summary is available. The real summary and `decideAction` arrive in Phase 6.
- **Gaps:** no Content-Security-Policy yet (Phase 7). The dev gallery is excluded from production builds by a page extension registered only for `next dev`; a misconfigured build would expose synthetic data only.

## Open items for Phase 7

STRIDE pass per trust boundary, abuse cases for each action type, data-retention and PII handling, a production proxy and TLS review, an incident-response runbook, and a penetration test.
