# Phase 6 owner checks

- Date: 2026-12-18 (slice S11). For the owner, by hand. Nothing here was run by Claude Code; the automated evidence is in the [verification matrix](phase6-verification.md).
- About an hour for sections 1 and 2, a few minutes for 3 and 4.

## 0. Before you start

1. `pnpm db:up`, then `pnpm db:reset` on the development database (it drops and reseeds it). The seed signs everyone in with the `SEED_PASSWORD` of your local `.env`.
2. For the click-through, the fake agent needs a script per case. Add this line to your local `.env` (a test setting, refused when `NODE_ENV=production`):
   `AGENT_FAKE_SCENARIOS=HG-1001=propose-refund,HG-1002=propose-full-refund,HG-1003=escalate,HG-1004=missing-facts`
   Leave `AGENT_RUNNER` unset or `fake`.
3. `pnpm dev`, then open `http://127.0.0.1:3000`. Use a separate browser profile or a private window for each person, so two people can be signed in at once.

Seeded people (organization Harbor Goods): `tier1@harbor.example` (Avery Tier1, tier 1), `tier2@harbor.example` (Blake Tier2, tier 2), `manager@harbor.example` (Casey Manager), `admin@harbor.example` (Dana Admin). Pine Street Supply has `admin@pine.example` and `tier1@pine.example`.

Every action shows its outcome in the **Actions** panel of the case. Only "Status: Done" means the server ran it.

## 1. Click-through

### Journey 1: late delivery (Avery, tier 1)

1. Open **HG-1001**. Ask "Why is order 8f3a21 late?" and choose **Investigate**. Expect the phases, the tool list with `getShipmentEvents`, shipment scans, a card **Refund the shipping fee** saying "Refund 6.00 USD on order ORD-8F3A21", and a reply draft.
2. Add a sentence at the end of the draft. **Send reply…** becomes disabled; choose **Request revision**. Expect "Sent to the agent. It is working on it.", then a new draft ending with your sentence.
3. **Approve** the refund card. Expect "Done. The server ran the action." and the request "Status: Done".
4. **Send reply…** on the draft, then **Send reply** in the dialog with the whole text. Expect a second request with "Status: Done" and nothing "Waiting".

### Journey 2: refund above the limit (Avery, then Blake, then Casey)

1. As Avery, open **HG-1002**, ask "Can we refund the broken lamp?", then **Approve** on **Refund the full order** (57.00 USD on ORD-91C0D4). Expect "Waiting for approval. Nothing has run yet." Avery has no **Approvals** link; opening `/approvals` says "Approvals are not available for your role."
2. As Blake, use only the keyboard: Tab to **Approvals**, Enter, Tab to **Approve: Refund 57.00 USD on order ORD-91C0D4**, Enter, Tab to **Approve request**, Enter. Expect "Approved. The server ran the action." with focus on that message, and an empty queue. Avery's panel shows "Status: Done" and "approved (Blake Tier2)".
3. Reset (`pnpm db:reset`, sign in again) and repeat step 1. As Casey, open **Approvals**, choose **Reject**, give a reason. Expect "Rejected. Nothing ran." Avery's panel shows "Status: Rejected" with the reason.
4. Self-approval, now also automated by the journey `journey 2: a requester promoted to tier 2 cannot approve their own refund, a manager approves it and it runs once` (matrix, section 1): repeat step 1. As Dana, open **Settings** and change Avery to **Tier 2 agent**. As Avery, reload: **Approvals** appears and lists Avery's own request. **Approve** it. Expect "Not done: you made this request, so someone else has to decide it." and the request still waiting. Then approve it as Casey: "Status: Done", run once.

### Journey 3: account access (Blake, tier 2)

Reset first. Open **HG-1003**, ask "Why can the customer not sign in?". Expect a security finding, a card **Escalate to tier 2**, no refund card, and a reply draft that names no security code, "locked", failed sign-ins or email address. Approve the escalation, then send the reply. Both end "Status: Done".

### Journey 4: missing facts (Casey, manager)

Open **HG-1004**, ask "Can we refund this customer?". Expect the form **Missing facts**. Enter order number `ORD-0A1B2C` and a purchase date; choose **Send to the agent**. Expect the form to go, "Provided by the reviewer" with your values, and an **Internal note** card. **Add note**: "Status: Done".

### Journey 5: review and audit (Casey, then Dana, then Avery)

On the development database the closed case HG-1006 has no history (only the end-to-end reset writes one), so make one: reset, repeat journey 2 steps 1 and 2 (Avery requests, Blake approves), then review HG-1002.

1. As Casey, open the case, then **Log and replay**. Step through with **Next step** and the keyboard. Expect each step to name who acted (a person, the agent or the system), the case view as it stood with its controls disabled, the decisions so far, and the audit entries of the case. The agent's own text appears only as a quotation marked "Written by the agent, not checked by the server".
2. Open **Audit**, filter **What** by "Approval granted", **Apply filters**. Expect the approval with Blake's name and a **Log and replay** link.
3. As Dana: the navigation is Policies, Audit, Usage, Settings. The case's log URL says "The log of a case is not available for your role." **Audit** says the list is without details or case content and offers no links.
4. As Avery (tier 1), the log URL of a case not assigned to Avery (HG-1006; copy its URL as Casey) says "This case does not exist, or you cannot see it."

### Members (Dana, admin)

Open **Settings**. Your own row says "You. Your own role cannot be changed." with no control. Change Avery from Tier 1 agent to Tier 2 agent: one confirmation, then "Changed. Avery Tier1 is now Tier 2 agent." Avery's next page load shows **Approvals**. Make Casey an administrator; the audit list (`/audit`) then holds the two role changes (type `member.role_changed`), without details for you. Note how the screen names that type: the web has no label of its own for it.

### Usage (Avery, then Casey)

After a run or two, Avery's **Usage** says "Your usage: the runs you started." and lists only Avery. Casey's says "Organization usage: the runs every member started." and lists everyone. Days are UTC, the last day is included, and the cost reads "Not complete" unless both `AGENT_PRICE_*` variables are set.

### Policies and the case filter (Blake)

**Policies**: every version with its status, creation time and the refund limit of each role in minor units (tier 1 5,000; tier 2 50,000; manager 500,000; admin 0), and clauses on demand; no control changes anything. **Cases**: press **Assigned to me** (Space works). The URL ends `?assigned=me`, the list keeps HG-1003 and HG-1006, and a reload keeps the filter. Avery sees a sentence instead of the toggle.

## 2. Live agent smoke test

This calls the real model provider and costs a little money. Claude Code did not run it.

1. In your local `.env` only, set `AGENT_RUNNER=sdk`, `AGENT_MODEL` to the model id you want to try, and `AGENT_API_KEY` to your provider key. Also set both prices of that model, `AGENT_PRICE_INPUT_MICROS_PER_MTOK` and `AGENT_PRICE_OUTPUT_MICROS_PER_MTOK`, in millionths of a US dollar per million tokens ([runbook](../runbook.md#agent-runs)). `AGENT_RUNNER=sdk` needs all four: without the model or the key the API doesn't start, and without the prices no run starts. Never paste the key into a chat, an issue or a commit; `.env` is ignored by git, and the logger redacts the key.
2. Keep the development database seeded (`pnpm db:seed` if needed). Run `pnpm agent:smoke`. It runs case HG-1001 once with the real model.
3. Success looks like: `status: completed`, `surface valid on first attempt: true`, at least one publish attempt with `rejected: 0`, a tool-call count, token counts, a number after `cost (micros)` and a duration. `run refused (503 service_unavailable)` means that the prices are missing.
4. Afterwards set `AGENT_RUNNER` back to `fake` (or remove it) if you want the scripted journeys again.

## 3. GitHub

1. **Actions** tab, workflow **audit**, **Run workflow** on `main`. The run summary says `Result: pass.` (advisories below `high` may be listed, the known `esbuild` one included), `Result: FAIL.` with a count, or `AUDIT UNAVAILABLE. This is not a clean result.` Only the first is clean.
2. **Insights → Dependency graph → Dependabot**: check that the last npm and GitHub Actions update runs succeeded, and whether any npm run failed on `engines.pnpm` (gap F5 in [CI and CD](../ci-cd.md)). Note whether the dependency graph lists npm packages at all (gap F1).

## 4. What to send back

- Per journey and screen: passed, or the step that differed with what you saw (a screenshot helps).
- Self-approval (journey 2, step 4): the exact message you saw.
- The smoke test's printed summary lines, **without** the key or anything from `.env`.
- The audit run's result line and its link, and the Dependabot state (last run per ecosystem, any failure message).
- Anything in the [backlog](phase7-8-backlog.md) you want moved.

## 5. Results (recorded 2026-12-22, P7-S1b)

- **Live smoke test (section 2), first run.** As the owner reported it in the P7-S1b task: model `claude-sonnet-5-6`, case HG-1001. Failed. Gathering ran five tools; the first analyzing request was refused with `400` (a replayed thinking block, "the tools list differs", `kind=tools_changed`); 0 publish attempts, so no repairs. Tokens and cost were not reported. Cause and fix: [ADR 0010 amendment](../adr/0010-agent-integration.md#amendment-2026-12-22-no-thinking-crosses-a-phase-and-a-provider-error-stays-in-the-package-p7-s1b). The owner reruns the smoke test after the fix; the printed summary was not handed over as a file (`_tasks/notes/owner-smoke.txt` did not exist), so nothing more is recorded.
- **Click-through (section 1), GitHub (section 3):** no results handed over (`_tasks/notes/owner-checks.txt` did not exist). Still open for the owner; the backlog keeps B45 and B47 open.

## 6. Manual checks by the owner (recorded 2027-01-02)

As the owner reported them; no device, browser or version was named.

| Check                | Result                               |
| -------------------- | ------------------------------------ |
| Keyboard only        | Works as expected                    |
| A real phone         | Works as expected                    |
| A password manager   | Works as expected                    |
| 200 % zoom           | Works as expected                    |
| A real screen reader | Not tested; not needed for now (B40) |

So no document may say that the app was tested with a screen reader or is fully accessible.
