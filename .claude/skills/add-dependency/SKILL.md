---
name: add-dependency
description: Add, upgrade or remove a package in CaseLens without weakening the pnpm release-age gate. Use before any pnpm add, up or remove.
---

Sources: [ADR 0004](../../../docs/adr/0004-runtime-and-versions.md), [ADR 0009](../../../docs/adr/0009-frontend-stack.md) and [Dependabot holds](../../../docs/ci-cd.md#holds-and-the-conditions-to-revisit-them).

1. Say why the package is needed and why nothing installed covers it (`dependency-evaluation` has the criteria). A new dependency is the owner's decision.
2. Check the boundaries: whether the importing package may use it (`.dependency-cruiser.cjs`), and that no hold covers it.
3. Add by name: `pnpm --filter <workspace> add <name>`. If the newest release must be avoided, explain why and propose the older version; the owner approves it each time. Never name a version younger than 24 hours.
4. Look at `git diff pnpm-workspace.yaml`. It must hold no `minimumReleaseAge*` key. If pnpm wrote one, remove it, choose an older release and tell the owner.
5. A package that wants to run install scripts needs the owner's decision before `allowBuilds` changes.
6. Check the manifests: an exact version, and the same version everywhere it appears.
7. Run `pnpm peers check`, `pnpm install --frozen-lockfile` and the `verify-change` skill.
8. Record the version and the reason where the repository keeps dependency notes (the ADR of the phase), if the owner asked for the record.
