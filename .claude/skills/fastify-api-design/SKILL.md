---
name: fastify-api-design
description: Design or change HTTP routes, validation, error handling, hooks and plugins in apps/api. Use before adding or changing a route.
---

# Fastify API design

## Purpose

Routes that validate their input, authorize in the service and answer in one consistent shape.

## When to use

A new or changed route, plugin, hook, error code, cursor, stream or request limit.

## Workflow

1. Put request and response schemas in `@caselens/contracts` (`gate-a-review` for new exports).
2. Write the route in the slice's `routes.ts` as a plugin that receives its services.
3. Parse every input with `parseInput`, and parse the response through its contract.
4. Pass the principal to the service. Authorization and visibility are decided there.
5. Throw the helpers of `platform/errors`; add a code only through contracts.
6. Register the plugin in `src/app.ts` inside the authenticated scope, unless it must be public.
7. Test with `app.inject`, plus integration tests for authorization and cross-organization access.
8. Update the route table in `apps/api/README.md` and the slice README.

## CaseLens conventions

- Routes live under `/api/v1`. A hidden, foreign or missing record is the same `404`.
- Mutating authenticated routes refuse a foreign `Origin` ([ADR 0011](../../../docs/adr/0011-sse-gateway.md#origin-check)).
- Lists use opaque cursors (`encodeCursor`, `decodeCursor`).
- 5xx answers never carry the original message. Logs never carry payloads or secrets.
- Streaming and resume rules are in [ADR 0011](../../../docs/adr/0011-sse-gateway.md).

## Upstream guidance

Read `.claude/skills/fastify-best-practices/SKILL.md` for plugin, hook and decorator behaviour.

## CaseLens overrides

- Validate with Zod contracts through `parseInput`, not Fastify JSON Schema or TypeBox.
- Authentication is Better Auth cookie sessions behind `platform/auth`, not bearer tokens.
- Tests use Vitest. The environment is read only in `platform/config`.
- Services open transactions. Never open one in a hook or hold one across a response.
- `fastify-plugin` or any other plugin package is a new dependency.

## Common mistakes

- Business rules or queries in a route handler.
- Returning a database row instead of the contract shape.
- Answering 403 where it reveals that a hidden record exists.
- A plugin that relies on encapsulation it doesn't have.

## Deliverables

Contracts, routes and who may call them, error cases, tests with results and updated READMEs.

## Official documentation

[Routes](https://fastify.dev/docs/latest/Reference/Routes/), [Encapsulation](https://fastify.dev/docs/latest/Reference/Encapsulation/), [Errors](https://fastify.dev/docs/latest/Reference/Errors/). Check the installed version in `apps/api/package.json`.
