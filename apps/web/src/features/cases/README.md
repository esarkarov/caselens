# Web feature: cases

The case queue at `/cases`, which opens a case's workspace.

- `components/case-list.tsx` — the first page of the cases the server shows the person. `tier2` and `manager` get an "Assigned to me" toggle (a button with `aria-pressed` and a status line) that puts `?assigned=me` in the URL, so a reload or a shared link keeps it. With it on, the list asks `GET /api/v1/cases` with `assignee` set to the signed-in person's id from `/me`; the server narrows the list, and the browser never hides rows itself. A `tier1` agent gets no toggle and a sentence saying they already see only their assigned cases, because the server holds them to those. An `admin` gets the server's refusal. The filter waits for `/me` before it asks for cases, and a failed `/me` is explained instead.
- `queries.ts` — query keys (the list key holds the assignee), `useCases` and `useCase` (also used by the workspace header).

The page wraps the list in `Suspense`, because it reads the URL with `useSearchParams`. Server Components render the shell. The list is fetched in the browser with TanStack Query ([ADR 0009](../../../../../docs/adr/0009-frontend-stack.md)). The status and type filters the API also takes have no control yet.
