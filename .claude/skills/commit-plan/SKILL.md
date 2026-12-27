---
name: commit-plan
description: Write the commit plan the owner runs from Windows cmd. Use at the end of any task that changed files, or when asked to commit, stage or prepare commits.
---

The owner runs the commits. You only read: `git status --short --untracked-files=all`, `git diff --stat`.

1. Group the changes so each commit has one purpose. Prefer one to three commits; the checks run on the final state, not on each commit. Put a rule change in the same commit as its ADR or amendment and its test.
2. Message: Conventional Commits, `type(scope): subject`, header at most 72 characters, subject not capitalised, no final period. Take scopes from `commitlint.config.js`; leave the scope out when none fits. No attribution trailers.
3. Check every message: `echo "<message>" | pnpm exec commitlint`.
4. Per commit, give:
   - `git add` with every path written out in double quotes, deleted files included. Never `.`, `-A` or a wildcard. Paths such as `apps/web/src/app/(app)/cases/[caseId]/page.tsx` need the quotes.
   - `git diff --cached --stat` and the file list and counts it should show.
   - `git commit -m "<message>"`, valid in cmd: double quotes only, no `%` and no line continuation.
5. Account for every line of `git status`: in a commit, or named as left out with the reason.

lint-staged formats staged files during the commit, so run `pnpm format:check` first and say if anything would still change.
