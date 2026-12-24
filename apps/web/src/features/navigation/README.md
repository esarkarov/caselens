# Web feature: navigation

The signed-in shell's navigation, built from the principal (`GET /api/v1/me`).

- `links.ts` — every route the shell links to, with the roles that can use it. A route is listed only once it exists; each later slice adds its own entry.
- `components/app-navigation.tsx` — the links for the signed-in role, the organization and the role, named with `ROLE_LABELS` from `shared/lib/role-labels.ts`, which the settings screen also uses. Signed out, or while `/me` fails, it shows nothing: the page explains its own state.
- `queries.ts` — the `/me` query and its key. `useMe` is exported for a screen that explains what the role can see.

There is no sign-out control yet.

- M10: the link list wraps (at 320 px with the 15 px body size it widened the page); the current link is the accent colour with a 2 px underline, which stays under forced colours.
