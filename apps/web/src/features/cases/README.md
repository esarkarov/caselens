# Web feature: cases

The case queue at `/cases`, which opens a case's workspace.

- `components/case-list.tsx` — the first page of the cases the server shows the person, in the API's order. `tier2` and `manager` get an "Assigned to me" switch that puts `?assigned=me` in the URL, so a reload, Back or a shared link keeps it. With it on, the list asks `GET /api/v1/cases` with `assignee` set to the signed-in person's id from `/me`; the server narrows the list, and the browser never hides rows itself. A `tier1` agent gets no switch and a sentence saying they already see only their assigned cases, because the server holds them to those. An `admin` gets the server's refusal. The filter waits for `/me` before it asks for cases, and a failed `/me` is explained instead. The line under the title counts the loaded cases by status and says so when the server has more.
- `components/case-rows.tsx` — the same content twice: a table, or a list below 760 px (`shared/hooks/use-min-width.ts`). One link for each row, on the subject; the row only changes its look under the pointer, so its text can be selected.
- `components/case-list-skeleton.tsx` (U1, 2027-01-01) — the table or the cards while the cases load; CSS chooses, so it is right before React runs. A failed later read keeps the list with a warning, except when the server refuses it for good. An empty list says whether the filter, the role or the organization is the reason; with the filter it offers "Show all cases". "Updating…" stands beside the count where there is room for it.
- `components/case-status-label.tsx` — a word and a shape for each status.
- The reads are in `@/entities/case`: query keys (the list key holds the assignee), `casesQuery` and `caseQuery` (used by the workspace and the case log).

There is no "Updated" column: that time is the case row's, which nothing in the product changes after it was created. It comes back when a change to the case updates it (backlog B119). An assignee is "You", "Assigned" or "Unassigned", because the API sends no name (backlog B117).

The page wraps the list in `Suspense`, because it reads the URL with `useSearchParams`, and shows `CaseListLoading` meanwhile. Server Components render the shell. The list is fetched in the browser with TanStack Query ([ADR 0009](../../../../../docs/adr/0009-frontend-stack.md)). The status and type filters the API also takes have no control yet (B37).
