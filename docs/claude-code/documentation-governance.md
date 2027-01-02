# Documentation governance

Who decides, what happens when sources disagree, and where each convention lives. The root [`CLAUDE.md`](../../CLAUDE.md) summarizes this document.

## Authority

When sources disagree, the higher level wins. Say that they disagree.

| Level | Source                                          | How to treat it                                                                                                               |
| ----- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1     | The project owner's explicit instructions       | Authoritative for implementation choices. Given in a session, they cover that task; recorded in the repository, they stand    |
| 2     | Product and domain requirements                 | The PRD, functional and non-functional requirements, security and domain rules, visible behaviour. Never violate one silently |
| 3     | The current implementation                      | Evidence of what exists, and of constraints and problems. Not automatically a pattern to keep                                 |
| 4     | ADRs and technical documents                    | Records of decisions and their reasons. Followed by default while valid; not permanent                                        |
| 5     | General practice, checked against official docs | For evaluating options. Nothing is adopted because it is fashionable                                                          |

A rule that a tool enforces (boundaries, ESLint, repository tests, guards, CI) changes only in the same change as the record that justifies it. It is never loosened just so that code passes.

## When the owner directs something a record forbids

The owner's current prompt is the source of truth ([root rule](../../CLAUDE.md#the-owners-prompt-comes-first)). An instruction that conflicts with a record (an ADR, a standard, a roadmap, a README, a skill or an earlier decision about architecture, structure, names or style) is carried out. The agent doesn't stop, refuse, ask for permission or weaken the request, and it names the conflict in its report. In the same change it records the supersession: a dated amendment, or a new ADR for a reversal, plus the update of any enforcing rule or test so that CI stays green (`record-decision` skill).

It stops only when the instruction:

- would break security, such as tenant isolation or the handling of model output, tool results and customer text as untrusted data;
- would lose data;
- would change a contract, the frozen schemas behind Gate A included, or the behaviour for the user, without being asked for;
- is technically impossible.

Then it explains this with evidence and proposes the nearest solution. The rules about secrets, `.env`, git writes, spending and the owner's database stand above every prompt.

An instruction applies to the current task. It becomes standing only when it is recorded.

## When the agent finds a conflict itself

This is for two records that disagree, or a record that no longer fits, where the prompt doesn't settle it. Only the part that depends on it waits.

1. Identify the conflicting statements.
2. Explain the technical consequences.
3. Propose the updated approach.
4. Distinguish product constraints from implementation conventions.
5. Update the relevant documentation when the owner approves the architectural change.
6. Record meaningful architectural changes in a new or superseding ADR, or a dated amendment.

Until the owner decides, the record holds: propose and stop, don't deviate.

Before a significant change relies on a recorded decision, judge its state:

| State                                | What to do                                     |
| ------------------------------------ | ---------------------------------------------- |
| Still valid                          | Follow it                                      |
| Valid but needs refinement           | Follow it and propose an amendment             |
| Outdated or no longer appropriate    | Say why and propose what supersedes it         |
| Contradicted by another source       | Name both, and say which the table above ranks |
| Unclear, or needs the owner's intent | Ask                                            |

## Practices

1. Record each significant architectural decision in an ADR or a dated amendment.
2. Never rewrite an accepted ADR so that history reads differently. Append, or supersede it with a new one.
3. Name what a new decision supersedes.
4. Documentation describes the actual implementation. Label anything planned.
5. Give each convention one source of truth.
6. Link to that source instead of repeating it.
7. A proposal binds nobody until the owner approves it.

## Sources of truth

| Subject                              | Source of truth                                                                   |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| Product behaviour and requirements   | [PRD](../CaseLens%20Product%20Requirements%20and%20Technical%20Architecture.pdf)  |
| Rules for every session              | `CLAUDE.md`, and the nested ones in `apps/web` and `apps/api`                     |
| Why something is the way it is       | [ADRs](../adr/) with their dated amendments                                       |
| Engineering principles               | [architecture principles](architecture-principles.md)                             |
| Package boundaries                   | [ADR 0002](../adr/0002-package-boundaries.md) and `.dependency-cruiser.cjs`       |
| Web folders, responsibilities, names | [web architecture](../architecture/frontend/README.md)                            |
| Web imports, rendering, behaviour    | [frontend guide](../frontend-architecture.md)                                     |
| API slices, data access, migrations  | [`apps/api/CLAUDE.md`](../../apps/api/CLAUDE.md)                                  |
| Setup, commands, Git hooks, commits  | [development](../development.md)                                                  |
| Running services and the database    | [runbook](../runbook.md)                                                          |
| CI and Dependabot                    | [CI guide](../ci-cd.md) and `.github/workflows`                                   |
| Threats and mitigations              | [threat model](../threat-model.md)                                                |
| Agent permissions, guards and hooks  | [hooks and permissions](hooks-and-permissions.md) and `.claude/`                  |
| Agents and skills                    | Their files; the [agent](agent-catalog.md) and [skill](skill-catalog.md) catalogs |
| Third-party skill text               | [third-party skills](third-party-skills.md)                                       |
| Dependency versions                  | The manifests and `pnpm-lock.yaml`                                                |

## History and living documents

ADRs, dated audits ([documentation audit](documentation-audit.md), [frontend stack audit](../frontend-stack-audit.md)) and `docs/spikes/` are history: they are appended to or left alone. Everything else is living and is corrected in place.

## Finding what is out of date

- The `documentation-maintenance` skill, after a change to behaviour, layout, commands or conventions.
- `pnpm test` runs `tests/repo/src/claude-docs.test.ts` over the Claude Code environment files: relative links and anchors, repository paths in code spans, both catalogs and the size of the root `CLAUDE.md`.
- No check judges whether a sentence is still true, and no check covers the other documents.
