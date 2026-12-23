# Web feature: auth

Sign-in.

- `components/sign-in-form.tsx` — posts to `/api/v1/auth/sign-in/email` through `shared/api-client`. The web app has no Better Auth client.
- `queries.ts` — the sign-in mutation; a successful sign-in clears the query cache.

There is no sign-out screen yet.

A `429` (P7-S2) shows "Too many sign-in attempts. Nothing was checked." with the wait, in the same words for every email, so it does not say whether an account exists.
