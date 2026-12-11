# Web feature: auth

Sign-in.

- `components/sign-in-form.tsx` — posts to `/api/v1/auth/sign-in/email` through `shared/api-client`. The web app has no Better Auth client.
- `queries.ts` — the sign-in mutation; a successful sign-in clears the query cache.

There is no sign-out screen yet.
