# shared/ui

Generic, product-agnostic UI used by more than one feature, built on Radix UI (`radix-ui`) and Tailwind CSS. Catalog components that render agent surfaces do **not** live here; they belong to `@caselens/renderer`, which never imports this folder.

- `button.tsx` — `Button` with the `primary` and `secondary` styles; `asChild` (Radix `Slot`) styles a single child such as a link.
- `request-problem.tsx` — what a page shows for a failed request: `401` (with a sign-in link), `403`, `404` and anything else, in plain words. It never shows the server's message, code or request id.

Other code imports a module by file, e.g. `@/shared/ui/button`; there is no barrel.
