# Web feature: auth

Sign-in and the shared view for a request that was refused.

- `components/sign-in-form.tsx` — posts to `/api/v1/auth/sign-in/email` through `shared/api-client`. The web app has no Better Auth client.
- `components/request-problem.tsx` — what a page shows for `401` (with a sign-in link), `403`, `404` and other failures.
- `queries.ts` — the sign-in mutation; a successful sign-in clears the query cache.

There is no sign-out screen yet.
