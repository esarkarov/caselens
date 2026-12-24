# Web feature: auth

Sign-in.

- `components/sign-in-form.tsx` — posts to `/api/v1/auth/sign-in/email` through `shared/api-client`. The web app has no Better Auth client.
- `queries.ts` — the sign-in mutation; a successful sign-in clears the query cache.

There is no sign-out screen yet.

A `429` (P7-S2) shows "Too many sign-in attempts. Nothing was checked." with the wait, in the same words for every email, so it does not say whether an account exists.

Sign-out and the end of a session (UI milestone M0, 2026-12-24; this replaces "There is no sign-out screen yet" above):

- `components/sign-out-button.tsx` — in the `(app)` header. It posts `/api/v1/auth/sign-out` through `shared/api-client`; a `2xx` or `401` is signed out. Until the server confirms it nothing is cleared, and a failure says "Not signed out: …". With unsent text it asks first, "Stay" before "Sign out".
- `components/session-boundary.tsx` — wraps the `(app)` layout and runs the clearing for a confirmed sign-out, a `401` from any query or mutation (not sign-in's), another tab's sign-out and a page restored from the back-forward cache. `useUnsentWarning(unsent)` marks text the person has not sent.
- `session-end.ts` — the one clearing, once: close the streams, cancel queries, clear and keep empty the caches, replace the page, then load the sign-in page. `leave-page.ts` does the last step.
- `session-channel.ts` — the BroadcastChannel `caselens-auth`; its only message is `signed-out`.
- `sign-in-reason.ts` and `components/sign-in-notice.tsx` — `/sign-in?reason=ended` or `signed-out`, read from a fixed list; any other value shows nothing.
