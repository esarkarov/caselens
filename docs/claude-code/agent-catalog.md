# Agent catalog

The subagents in `.claude/agents`. Each file holds its scope, rules and limitations. Delegate only when specialist focus adds value over doing the work in the session; every delegation starts from a fresh context.

`software-architect`, `code-reviewer` and `security-engineer` can read and search only. The other four can also edit and run commands, under the same permissions and hooks as the session. All use the session's model, because every one of them makes judgement calls.

| Agent                 | Purpose                             | When to use                                                 | Source                                                    |
| --------------------- | ----------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------- |
| `software-architect`  | Judges structure and trade-offs     | A cross-package or cross-feature design, before it is built | [definition](../../.claude/agents/software-architect.md)  |
| `frontend-engineer`   | Implements the web app and renderer | Substantial UI, routing, query or stream work               | [definition](../../.claude/agents/frontend-engineer.md)   |
| `backend-engineer`    | Implements the API and database     | Substantial route, service, schema or transaction work      | [definition](../../.claude/agents/backend-engineer.md)    |
| `typescript-engineer` | Solves type problems                | Hard types, public package types, unsound or slow typing    | [definition](../../.claude/agents/typescript-engineer.md) |
| `testing-engineer`    | Chooses and writes tests            | A test strategy, a missing level, a flaky or failing suite  | [definition](../../.claude/agents/testing-engineer.md)    |
| `code-reviewer`       | Reviews a finished diff             | A large or risky change, after it is written                | [definition](../../.claude/agents/code-reviewer.md)       |
| `security-engineer`   | Reviews for security defects        | Changes that touch a trust boundary                         | [definition](../../.claude/agents/security-engineer.md)   |

The read-only agents can't run Git or tests. Give them the path of a file that holds the diff.

## Examples

- "Have `software-architect` compare keeping policy search in `apps/api` with moving it to a package."
- "Write the diff to the scratchpad and have `security-engineer` review it."
