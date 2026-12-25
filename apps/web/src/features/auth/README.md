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

The account menu (UI milestone M11, 2026-12-25; replaces the `sign-out-button.tsx` line above):

- `components/account-menu.tsx` — a Radix DropdownMenu at the foot of the sidebar and of the drawer, opened from a button named "Account: <role>" (`/me` names no person; in the rail the button shows the role's initial). Theme (System, Light, Dark; the former header radio group) and "Sign out". Choosing closes the menu. Chosen in the drawer, Sign out closes the drawer first.
- `components/sign-out.tsx` — `SignOutProvider`, around the shell in the `(app)` layout, keeps every rule of M0 (one request, nothing cleared until the server confirms, both failure messages, the question about unsent text, the other tabs). Because the menu closes, "Signing out…" (a status) and a failure (an alert, with Dismiss) show in a fixed region outside it, at every width. Focus goes back to the account button after "Stay", a failure or Dismiss, or to "Open navigation" when the drawer has gone.
- `components/session-boundary.tsx` (M11): an ended session sets the title to "CaseLens" as it hides the page; the shell sits inside the boundary, so nothing naming the role or the organization stays.

A `401` while a sign-out waits for its answer (B92, 2026-12-25): it confirms the sign-out, whichever request got it. `session-boundary.tsx` owns the message to the other tabs, so it is sent once, before the page leaves; a late sign-out answer adds nothing. Without a waiting sign-out, or after one that failed, a `401` means that the session ended and no other tab is told.
