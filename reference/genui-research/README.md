# GenUI research (reference only)

The verified research implementation of CaseLens generative UI: surface schema (`src/ui-schema.ts`), component catalog (`src/catalog.ts`), patch reducer (`src/reducer.ts`), React renderer (`src/renderer.tsx`), event sequencer (`src/events.ts`) and action authorization (`src/actions.ts`), covered by 12 tests in `test/all.test.tsx`.

It is read-only reference material, not part of the pnpm workspace, and is excluded from formatting, linting, typechecking, tests, builds and the boundary check. Phase 3 will port it into `@caselens/contracts`, `@caselens/catalog` and `@caselens/renderer`; do not import from it.

Run the tests standalone from a copy outside the repo:

```sh
npm ci --ignore-scripts
npx tsx --test test/all.test.tsx
```
