# Web feature: auth

Sign-in.

- `components/sign-in-form.tsx` — posts to `/api/v1/auth/sign-in/email` through `shared/api-client`. The web app has no Better Auth client.
- `schemas/credentials.ts` — the two fields, as they were typed. It has no rule of its own: the browser and the server check them.
- `api/auth.ts` — the sign-in and sign-out requests and their keys. `hooks/use-sign-in.ts` — the sign-in mutation; a successful sign-in clears the query cache.

A `429` (P7-S2) shows "Too many attempts." with the wait, in the same words for every email, so it does not say whether an account exists.

Sign-out and the end of a session (UI milestone M0, 2026-12-24):

- `components/sign-out.tsx` — posts `/api/v1/auth/sign-out` through `hooks/use-sign-out.ts`; a `2xx` or `401` is signed out. Until the server confirms it nothing is cleared, and a failure says "Not signed out: …". With unsent text it asks first, "Stay" before "Sign out".
- `components/session-boundary.tsx` — wraps the `(app)` layout and draws the pages, the check of a restored page or the end of the session.
- `hooks/use-session-lifetime.ts` — runs the clearing for a confirmed sign-out, a `401` from any query or mutation (not sign-in's), another tab's sign-out and a page restored from the back-forward cache. It creates the session's control and its end once, and watches the caches and the other tabs.
- `hooks/use-restored-page.ts` — hides a restored page and asks with `readMe` of `@/entities/person`, past the query cache: one request, no retry, nothing stored.
- `api/create-session-control.ts` — the rules without React: which reason an end has, whether the other tabs are told, who was confirmed, and the marks for unsent text. `models/session-control.ts` is what the pages get of it, and `hooks/use-session-control.ts` holds the context. `useUnsentWarning(unsent)` (`hooks/use-unsent-warning.ts`) marks text the person has not sent.
- `api/session-end.ts` — the one clearing, once: close the streams, cancel queries, clear and keep empty the caches, replace the page, then load the sign-in page. `utils/leave-page.ts` does the last step.
- `api/session-channel.ts` — the BroadcastChannel `caselens-auth`; its only message is `signed-out`.
- `utils/sign-in-reason.ts` and `components/sign-in-notice.tsx` — `/sign-in?reason=ended` or `signed-out`, read from a fixed list; any other value shows nothing.

The account menu (UI milestone M11, 2026-12-25):

- `components/account-menu.tsx` — a Radix DropdownMenu at the foot of the sidebar and of the drawer, opened from a button named "Account: <name>, <role>", or "Account: <role>" without a name; in the rail it shows the initial of the name or of the role. Theme (System, Light, Dark; the former header radio group) and "Sign out". Choosing closes the menu. Chosen in the drawer, Sign out closes the drawer first.
- `components/sign-out.tsx` — `SignOutProvider`, around the shell in the `(app)` layout, keeps every rule of M0 (one request, nothing cleared until the server confirms, both failure messages, the question about unsent text, the other tabs). Because the menu closes, "Signing out…" (a status) and a failure (an alert, with Dismiss) show in a fixed region outside it, at every width. Focus goes back to the account button after "Stay", a failure or Dismiss, or to "Open navigation" when the drawer has gone.
- `hooks/use-session-lifetime.ts` (M11): an ended session sets the title to "CaseLens" as it hides the page; the shell sits inside the boundary, so nothing naming the role or the organization stays.

A `401` while a sign-out waits for its answer (B92, 2026-12-25): it confirms the sign-out, whichever request got it. `create-session-control.ts` owns the message to the other tabs, so it is sent once, before the page leaves; a late sign-out answer adds nothing. Without a waiting sign-out, or after one that failed, a `401` means that the session ended and no other tab is told.

A `401` before anyone was confirmed (2026-12-29): the page never had a signed-in answer, so there is no session to speak of. The clearing runs as always, and the plain `/sign-in` opens without a message. "Confirmed" lasts as long as the loaded page: a reload or a new tab starts without it, because nothing about the person is stored in the browser.

Sign-in and the person's name (UI milestone M15, 2026-12-27; replaces the words of the `429` and the name of the account button above):

- `api/sign-in-problem.ts` — why a sign-in failed, only as far as the answer proves it: a wrong email or password (Better Auth's code), an address that is not accepted (the exact refusal of the API's origin check), too many attempts with the wait, a `5xx`, no network, or "Sign-in failed. Try again.". It has to match the words of `requireAllowedOrigin` in `apps/api/src/platform/http`.
- `components/sign-in-form.tsx` — the message stands above the fields. After a wrong password the email stays, the password is cleared and takes the focus, and both fields are marked alike; any other message takes the focus itself. While it signs in, the button says so and nothing is sent twice, not even after two submits at once. The fields are uncontrolled, so what a password manager filled in before React was ready stays and is sent. They have no `name`, so a form sent before that moment puts nothing in the address. "Show password" starts hidden, also when the browser brings the page back.
- `components/account-menu.tsx` — the person's own name from `/me` with the role below it, and the role alone without a name. The button is named "Account: <name>, <role>"; a long name is cut on the screen only. Before `/me` answers, the place has the shape of the account (U2).

Sign-out always asks (U1, 2027-01-01; replaces "With unsent text it asks first" above): `components/sign-out.tsx` opens the dialog every time, "Stay" first and focused. With unsent text it also warns that this text will be lost. Two fast clicks on "Sign out" in the dialog send one request. The dialog stays open until the answer comes, and nothing closes it in the first 10 seconds; after them it says that this takes longer than usual and can be closed, while the one request runs on and still signs out when it is confirmed. This replaces the fixed region with its status, alert and Dismiss. A problem is shown in the dialog with "Try again" and "Stay": "Not signed out" only after a `4xx`, otherwise "Result not known", because the session may have ended.

Without a person (U3, 2027-01-01): when `/me` cannot be read, `components/account-menu.tsx` is named "Account" and shows a figure instead of an initial. Theme and "Sign out" work as always. It stays while `/me` is read again, so an open menu never closes by itself. After a `401` there is no menu, because the page leaves.
