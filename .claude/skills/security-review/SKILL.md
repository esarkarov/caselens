---
name: security-review
description: Assess a change or design against the CaseLens threat model. Use for data access, auth, routes, agent, rendering, streams, secrets or dependencies.
---

# Security review

## Purpose

Find realistic ways to read, change or approve what one shouldn't, or to make the product trust untrusted data.

## When to use

A change or design that touches a trust boundary. This skill replaces Claude Code's built-in `/security-review` here.

## Workflow

1. Get the change as a diff file, or from `git diff HEAD` and the untracked files. Or name the area under review.
2. Read the [threat model](../../../docs/threat-model.md) and the ADRs that govern the touched code.
3. Follow each item below from the entry point to the data.
4. For each defect write the path: attacker, controlled input, steps, impact.
5. Note new threats or gaps the threat model should record.

From the main session, you may give the diff to the `security-engineer` agent as a file in the scratchpad. An agent doing this review doesn't delegate.

## CaseLens conventions

- Tenant isolation: every query filtered by `organizationId`, composite foreign keys on child rows, no request path to a cross-organization query. The one recorded exception is in the [ADR 0007 amendment](../../../docs/adr/0007-phase-2-backend.md).
- Authorization: in services, with the caller's visibility; hidden records answer 404.
- Requests: principal resolution, the origin check on mutating routes, input parsing, errors that leak nothing.
- Untrusted model output and customer text: surfaces validated against the closed catalog on server and client, no raw HTML or unvetted URL, `untrusted()` blocks in prompts, strict tool inputs, run-scoped ids never from tool arguments.
- Human approval: the agent has no tool that acts, and effect summaries come from the server.
- Event streams: session visibility, resume that can't cross sessions, limits kept.
- Audit and logs: state changes audited, `audit_log` append-only, secrets and personal data redacted.
- Supply chain and settings: new install scripts, release-age exclusions, environment reads outside `platform/config`.

## Common mistakes

- Calling something exploitable without a path.
- Treating schema validation as authorization.
- Trusting the client's copy of a rule.
- Printing a secret while showing that it leaks.

## Deliverables

Findings, most severe first (Critical, High, Medium, Low), each with file and line, the path step by step, the impact and the rule or threat it breaks. With none, list what you checked and what you could not.

## Official documentation

[OWASP Top 10](https://owasp.org/Top10/), [OWASP API Security](https://owasp.org/API-Security/), [OWASP Top 10 for LLM applications](https://genai.owasp.org/llm-top-10/).
