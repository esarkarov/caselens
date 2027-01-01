# Logging

One pino logger writes JSON lines to `stdout` ([ADR 0014](../../../../../docs/adr/0014-phase-7-security-observability.md), D6). `LOG_LEVEL` sets the level; any other value than pino's levels stops the start.

- `log-fields.ts`: `LogFields`, the one definition of the names that place a line, and the scope that adds them.
- `request-log.ts`: the lines of a request, and Fastify's own lines without error messages and URLs.
- `describe-failure.ts`: what a line may say about an error.
- `index.ts`: `createLogger`, redaction, `createRefusalLog`, `logSensitiveRead`, request ids.

## What places a line

| Written by                                     | Fields                                                                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A request                                      | `requestId`, `route` (method and pattern); `organizationId`, `userId`, `sessionId` and `runId` from when it knows them |
| The finished request                           | the same, with `status` and `durationMs`                                                                               |
| A run                                          | `runId`, `sessionId`, `organizationId`, and the `requestId` that started or retried it                                 |
| Sweeps, the feed, start, shutdown and the like | `component`, one of `LogComponent`                                                                                     |

A service needs no request logger: `withLogFields` opens a scope, `addLogFields` adds to it, and every logger made by `createLogger` writes the fields of the scope it is called in. A name the logger already carries is not repeated.

- `incoming request` is a `debug` line. Every request ends with one `info` line: `request completed`, or `request aborted by the client`.
- An event stream writes `event stream opened` and `event stream closed` (with `reason` and `durationMs`) instead.
- A successful health check is a `debug` line.
- A path without a route is `GET (no route)`; the path itself is not written.

## Never logged

- Secrets, cookies, the CSRF token, passwords, emails and names of people.
- A message, an interaction value, a prompt, the model's text, a surface, a tool's arguments and its result.
- The arguments, summary and reasons of an action or an approval.
- A URL, a query, route parameters as sent, and a body.
- The message of an error, its query and values, and PostgreSQL's `detail`, `hint` and `where`. Log `describeFailure(error)`.

`log-leaks.int.test.ts` plants a sentence in each of these places, drives a case through the real API at level `trace` and searches the log, `stdout`, `stderr` and the console.

## Output that is not the logger

- `main.ts` writes to `stderr` when the API cannot start: a `ConfigError` names the setting, anything else only its name, code and stack.
- Scripts an operator starts by hand (`src/scripts`) print to the terminal. `agent:smoke` and `agent:run-fake` print the events of a seeded case, its text included; both refuse `NODE_ENV=production`.
- Node.js prints its own process warnings, such as a deprecation, to `stderr`.

Better Auth and the AI SDK write to the console by default. `platform/auth` gives Better Auth a logger that keeps the failure and drops the text, and lets it throw instead of printing; `@caselens/agent` switches the SDK's global warning logger off and hands over only the kind of a warning.
