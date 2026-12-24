# shared/ui

Generic, product-agnostic UI used by more than one feature, built on Radix UI (`radix-ui`) and Tailwind CSS. Catalog components that render agent surfaces do **not** live here; they belong to `@caselens/renderer`, which never imports this folder.

- `button.tsx` — `Button` with the `primary` and `secondary` styles; `asChild` (Radix `Slot`) styles a single child such as a link.
- `modal.tsx` — `Modal`, a Radix dialog with a title and a description, and `ModalCancel`. The caller says where focus goes after a dismissal.
- `reason-dialog.tsx` — `ReasonDialog`, a `Modal` that asks for a reason of 1 to 500 characters.
- `notice.tsx` — `Notice`, the live region that announces the answer to a command and takes focus.
- `request-problem.tsx` — what a page shows for a failed request: `401` (with a sign-in link), `403`, `404` and anything else, in plain words. It never shows the server's message, code or request id.
- `request-problem.tsx`, `429` (P7-S2): its own words with the wait from `Retry-After` (`tooManyRequestsWait` in `shared/api-client`, which the screens with commands, sign-in included, use too). Queries do not retry a `429` (`shared/lib/providers.tsx`).
- `request-problem.tsx`, a refused CSRF token (P7-S3): "This page is out of date. Reload the page." instead of the role words of a `403` (`isRequestNotVerified` in `shared/api-client`, which the screens with commands use too). `shared/api-client` sends the `x-csrf-token` header with every mutation to `/api/v1`, read from the cookie when the request is sent; when the cookie is missing it asks `GET /me` once first, and it never sends a refused request again.

- `scroll-region.tsx` (M0) — `ScrollRegion`, a labelled, focusable region that scrolls a wide table sideways instead of the page; `relative`, so a visually hidden label inside cannot widen the page. Used by the audit, policies and members tables.
- `modal.tsx` (M0): `ModalCancel` takes its words as children, "Cancel" by default.

Other code imports a module by file, e.g. `@/shared/ui/button`; there is no barrel.
