# Feature slice: usage

Runs, tokens and estimated cost per member and UTC day, read from `runs` (PRD 8.3 `GET /usage`, [ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). There is no usage table.

- `routes.ts` — `GET /usage?from=&to=`: parses `UsageQuery` and answers `UsageResponse.parse(...)`, after one `sensitive read` log line.
- `service.ts` — the reader rule: `tier1` and `tier2` read the runs they started, `manager` and `admin` every run of the organization. Sums arrive as text and are added as `bigint`; a sum past `Number.MAX_SAFE_INTEGER`, or more than 5,000 rows, answers `400 validation_failed` asking for fewer days, so nothing is cut or rounded. `costMicros` is `null` in a row or the totals when any run it covers has no cost.
- `repository.ts` — one grouped query per request, filtered by organization, by `started_at` (`from` inclusive, `to` exclusive) and, for the own rule, by `started_by`. It reads `runs_organization_started_idx`.

A run counts on the UTC day it started, for the person who started it, whatever its status; a retried run is one run. No case, prompt, model output or model name is read.
