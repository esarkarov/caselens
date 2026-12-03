---
name: backend-domain-design
description: Model business rules, state transitions, persistence boundaries and transactions in apps/api. Use when a change adds logic or writes data.
---

# Backend domain design

## Purpose

Keep each rule in one place that can enforce it, including under concurrency.

## When to use

A new use case, state machine, write path, cross-slice call or port.

## Workflow

1. Name the use case, who may perform it and what must always stay true.
2. Make states and transitions explicit types; reject the rest.
3. Put the rule in the service. The repository holds queries; the route holds HTTP.
4. Define the transaction: what it locks, what it writes and which event and audit rows go with it.
5. Ask what happens when it runs twice, concurrently, or after the run was cancelled or reaped.
6. Back the invariant with a database constraint where one can express it.
7. Test the rule in unit tests, and locking and constraints against PostgreSQL.

## CaseLens conventions

- Slices, `organizationId`, session locks and the fenced executor write: [apps/api/CLAUDE.md](../../../apps/api/CLAUDE.md).
- A state change writes its event in the same transaction ([ADR 0010](../../../docs/adr/0010-agent-integration.md)).
- The agent proposes. The server executes only what a person approved, after authorizing it again.
- The agent sees data through ports that the server binds to the organization, session, run and case.
- Money is integer minor units with an ISO 4217 code ([ADR 0007](../../../docs/adr/0007-phase-2-backend.md#money)). Ids come from `newId`.

## Common mistakes

- Reading, deciding and writing without a lock or a conditional update.
- Taking ids that scope data from a request body or a tool argument.
- Calling a model or another network service inside a transaction.
- Domain layers, interfaces or event buses with one implementation.

## Deliverables

Rules and invariants, transaction and locking design, idempotency behaviour, audit entries, tests and open risks.

## Official documentation

[PostgreSQL explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html), [transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html).
