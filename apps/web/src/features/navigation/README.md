# Web feature: navigation

The signed-in shell's navigation, built from the principal (`GET /api/v1/me`).

- `links.ts` — every route the shell links to, with the roles that can use it. A route is listed only once it exists; each later slice adds its own entry.
- `components/app-navigation.tsx` — the links for the signed-in role, the organization and the role, named with `ROLE_LABELS` from `shared/lib/role-labels.ts`, which the settings screen also uses. Signed out, or while `/me` fails, it shows nothing: the page explains its own state.
- `queries.ts` — the `/me` query and its key. `useMe` is exported for a screen that explains what the role can see.

There is no sign-out control yet.

- M10: the link list wraps (at 320 px with the 15 px body size it widened the page); the current link is the accent colour with a 2 px underline, which stays under forced colours.

## Application shell (UI milestone M11, 2026-12-25; replaces the lines above where they differ)

- `components/app-shell.tsx` — the signed-in frame. From 1024 px a sidebar beside the page (216 px expanded, 60 px rail); below 1024 px a top bar with "Open navigation" and the page's name, and a Radix Dialog drawer named "Navigation" (focus in, kept and returned; closes with Escape, a click outside, "Close navigation", a chosen link and a window that becomes 1024 px or wider; 180 ms, none with reduced motion). The page scrolls as a document; the sidebar is sticky and scrolls by itself.
- No jump: CSS picks the default by width (the `rail` variant in `app/globals.css`); the layout reads `cl-sidebar` (`sidebar-choice.ts`, the attributes of `cl-theme`) and only `expanded` or `rail` reaches the page, as `data-sidebar` on the shell. The collapse control (`collapse-control.tsx`) carries both names and CSS shows the right one, so it is right before hydration. A display preference: no authorization reads it, and sign-out keeps it.
- `components/sidebar-content.tsx` — the brand mark (inline SVG, no marker colour), the organization, the links and the foot (collapse control, account menu from `features/auth`). Before `/me` answers it keeps its size and lists nothing.
- `components/app-navigation.tsx` replaces the M10 list: `links.ts` unchanged, a Lucide icon and the text for each link, the current link (`page-name.ts` `isCurrent`; a case page and its log mark Cases) with `aria-current="page"`, the `nav2` tint, a 3 px bar at the edge and bold. Approvals gets the waiting count from `@/features/approvals` (only for roles with that link): the accessible name "Approvals, 2 waiting", the number drawn by `count-marker.tsx`, one of the three files allowed the marker colours (`tests/repo/src/marker-colour.test.ts`).
- `components/rail-tooltip.tsx` — in the rail only, a Radix Tooltip with the control's name on hover and focus; Escape closes it.
- `components/case-breadcrumb.tsx` — "Cases / HG-1001" in a `nav` named "Breadcrumb", on the case page and its log.
- `shell-context.ts` — where a part is drawn (rail, drawer) for the account menu, and `usePageReference(reference, title)`: the case reference in the top bar, and a title from the reference only (`shared/lib/document-title.ts`).
- `page-name.ts` — the top bar's name for a path. `use-viewport.ts` — the two widths as `phone`, `desktop` or `wide` for script (`null` on the server).
- Links are filtered for convenience only; the server decides access.
- `components/open-navigation-name.tsx` (M14) — the name of the phone's menu button: "Open navigation. Approvals, 1 waiting", with the count marker, for roles that have the Approvals link.
