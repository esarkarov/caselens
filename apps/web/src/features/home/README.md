# Web feature: home

The public page at `/`. It reads no session, loads no data and has no client component.

- `components/hero.tsx`, `how-it-works.tsx`, `who-does-what.tsx`, `way-in.tsx`: the sections in reading order. `app/page.tsx` puts them together. The headline in `hero.tsx` has sizes of its own, which the owner approved for this page only: at most four lines, and larger than a section title at every width.
- `components/case-excerpt.tsx`: the example, with invented data and nothing that takes the focus. It uses the marker once, where a person decides, so it is on the list of `tests/repo/src/marker-colour.test.ts`.
- `components/action-link.tsx`: a link with the look of `shared/ui/button`, which is a client component and would add script to this page. Change both together.
- `constants/author-line.ts`: the lines of a case view by author (design system section 6). The example and "Who does what" use them; `how-it-works.tsx` draws the agent's and the person's line along its steps.

**Every sentence about the product must be true in the code.** When a rule for actions, approvals, roles or the audit log changes, read this page again. The sentence that actions are simulated goes when `createMockActionExecutor` is replaced.
