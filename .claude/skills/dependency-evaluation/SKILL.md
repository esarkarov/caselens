---
name: dependency-evaluation
description: Judge whether a library or tool should be added, upgraded, replaced or removed. Use before proposing one; add-dependency covers the commands.
---

# Dependency evaluation

## Purpose

Decide with evidence whether a dependency earns its cost.

## When to use

Anyone proposes a package, tool, GitHub Action, container image or vendored file. Once approved, `add-dependency` covers the mechanics.

## Workflow

1. State the need and the code you would otherwise write.
2. Check what the repository already has, and the rejected and deferred lists in [ADR 0009](../../../docs/adr/0009-frontend-stack.md).
3. Compare at least one alternative, including no dependency.
4. Check from primary sources: license, maintenance and release history, release age, install scripts, transitive packages, advisories, types and ESM support, peer ranges against our versions, and bundle cost for the web.
5. Check where it may be imported, and which boundary rule keeps it there.
6. Recommend, with what would make you change your mind. The owner decides.

## CaseLens conventions

- Exact versions, identical in every manifest; a committed lockfile.
- The release-age gate stays on and gets no exclusions ([ADR 0009](../../../docs/adr/0009-frontend-stack.md#adding-packages-the-release-age-hazard)).
- Only packages already approved may run install scripts.
- Vendors stay isolated: the AI SDK, Drizzle and Better Auth each in one place ([ADR 0002](../../../docs/adr/0002-package-boundaries.md)).
- A stack change is recorded as an ADR or amendment.
- Third-party skill text follows [third-party skills](../../../docs/claude-code/third-party-skills.md).

## Common mistakes

- Judging by popularity or fashion.
- A second library for a job one already does.
- Trusting a README's claims about license or size without checking the files.
- Running an installer or `npx` to try something.

## Deliverables

Need, options, checked facts with their sources, cost, recommendation, and what stays unverified.

## Official documentation

[pnpm settings](https://pnpm.io/settings), [pnpm audit](https://pnpm.io/cli/audit), [OSV](https://osv.dev/).
