# shared/ui

Generic, product-agnostic UI primitives built on Radix UI (`radix-ui` is installed) and Tailwind CSS. Catalog components that render agent surfaces do **not** live here; they belong to `@caselens/renderer`.

Empty until a screen needs a primitive (Phase 6 per [ADR 0009](../../../../../docs/adr/0009-frontend-stack.md), _Deferred_). Other code imports a primitive by file, e.g. `@/shared/ui/button`; there is no barrel.
