# shared/ui

Generic, product-agnostic UI used by more than one feature, built on Radix UI (`radix-ui`) and Tailwind CSS. Catalog components that render agent surfaces do **not** live here; they belong to `@caselens/renderer`, which never imports this folder.

- `button.tsx` — `Button`; `asChild` (Radix `Slot`) styles a single child such as a link.
- `modal.tsx` — `Modal`, a Radix dialog with a title and a description, and `ModalCancel`. The caller says where focus goes after a dismissal.
- `reason-dialog.tsx` — `ReasonDialog`, a `Modal` that asks for a reason of 1 to 500 characters.
- `notice.tsx` — `Notice`, the live region that announces the answer to a command and takes focus.
- `request-problem.tsx` — what a page shows for a failed request: `401` (with a sign-in link), `403`, `404` and anything else, in plain words. It never shows the server's message, code or request id.
- `request-problem.tsx`, `429` (P7-S2): its own words with the wait from `Retry-After` (`tooManyRequestsWait` in `shared/api-client`, which the screens with commands, sign-in included, use too). Queries do not retry a `429` (`app/providers.tsx`).
- `request-problem.tsx`, a refused CSRF token (P7-S3): "This page is out of date. Reload the page." instead of the role words of a `403` (`isRequestNotVerified` in `shared/api-client`, which the screens with commands use too). `shared/api-client` sends the `x-csrf-token` header with every mutation to `/api/v1`, read from the cookie when the request is sent; when the cookie is missing it asks `GET /me` once first, and it never sends a refused request again.

- `scroll-region.tsx` (M0) — `ScrollRegion`, a labelled, focusable region that scrolls a wide table sideways instead of the page; `relative`, so a visually hidden label inside cannot widen the page. Used by the audit, policies and members tables.
- `modal.tsx` (M0): `ModalCancel` takes its words as children, "Cancel" by default.

## Design system (M10)

Every class is a token name from `src/app/globals.css` (colours, type roles, `rounded-control`, `rounded-dialog`, `shadow-dialog`); `tests/repo/src/design-tokens.test.ts` refuses a raw palette class, hex, `dark:`, default size, radius, shadow or `tabular-nums`.

- `button.tsx` (M10): variants `primary`, `outline` and `quiet`; sizes `normal` (42 px, 46 px below 1024 px) and `small` (34 px); built with `class-variance-authority`. `disabledReason` keeps the button focusable with `aria-disabled="true"`, ignores clicks and shows the reason as visible text tied by `aria-describedby`.
- `cn.ts` — `clsx` plus `tailwind-merge`, taught the token names so a size and a colour on the same `text-` prefix both survive.
- `focus-ring.ts` — `FOCUS_RING` (`focus-visible`) and `FOCUS_RING_ANY` (`focus`, for elements focused by script): a 3 px `focus` outline, 2 px off.
- `field.ts` — `FIELD` and `FIELD_LABEL` for inputs, selects and text areas (`aria-invalid` turns the border `bad`).
- `table.ts` — `TABLE`, `TABLE_HEAD_ROW`, `TABLE_ROW`, `TABLE_CELL`.
- `notice.tsx` (M10): tones `success` (`ok`), `progress` (ink on pane), `problem` (`bad`), each with a `lucide-react` icon that is `aria-hidden` and never alone.

Other code imports a module by file, e.g. `@/shared/ui/button`; there is no barrel.

## Application shell (M11)

- The theme is chosen in the account menu (`features/auth/components/account-menu.tsx`). Its state is in `shared/ui/theme-provider.tsx`, its cookie rules in `shared/utils/theme.ts`.
- `page-frame.ts` — `PAGE_FRAME`, the frame of a signed-in page's `<main id="content" tabIndex={-1}>`: left-aligned beside the sidebar, 40 px in (18 px below 1024 px), no outline when the skip link focuses it. Each page adds its own `max-w-*`.

- `logo.tsx` (M15) — `Logo`, the sign beside the product name in the sidebar and on the sign-in page. The caller gives the colour of the margin bar.

## Workspace panes (M12a)

- `page-frame.ts` is not used by the case page any more: its header and panes have their own padding.
- `button.tsx` — with `disabledReason` the button stays the same element, so one that becomes unavailable while focused keeps the focus. The workspace's "Investigate" is its first product user.
- `request-problem.tsx` — `retry` (`missing`, `onRetry`) is for one part of a page: it says what is missing and offers "Try again". A `401` and a refused CSRF token keep their own words.

## Decisions (M12b)

- `modal.tsx` — `initialFocus` names the element that gets the focus on opening, and `ModalCancel` takes a `ref` for it. The dialog stands above sticky parts of the page and scrolls when it is taller than the window.

## Corrections (M12c)

- `unbroken.tsx` — `unbroken(text)` keeps a short order number or date on one line and leaves the characters as they are. `modal.tsx` uses it for the title and the description, the workspace for the reading line and the record pane. The renderer has its own copy.
- `notice.tsx` (M13) uses it too, in one `span` beside the icon.

## Approvals (M14)

- `reason-dialog.tsx` — Cancel comes first and the limit is shown. `ended` says why nothing can be sent any more: the text stays, read-only, and only "Close" is left.
- `tab-list.tsx` (shared since M16) — the tabs of the approvals page and, on a phone, of the replay: arrow keys, Home, End, one tab stop. No Radix Tabs, because of the page policy.

## Polish (M17c)

- `modal.tsx` — `ModalActions` holds the buttons of every dialog: on the right, or each in a line of its own in full width when they don't fit beside each other. Their order in the code is their order for the keyboard.
- `tab-list.tsx` — four short tabs fit at 320 px. When they don't fit, the list scrolls until the chosen tab and its focus ring are whole.
- Icons from `lucide-react` have a line of 1.7. Loading bars have square corners; `rounded-control` is for controls.

## States (U1, 2027-01-01)

This replaces the still bars of M17c and the three tones of M10.

- `skeleton.tsx` — the parts of a skeleton: line, heading, icon, button, field, table row, table and panel. A page combines them in its feature. They are hidden from screen readers and fade slowly, only behind `motion-safe`, so a sentence with `role="status"` stands before them. A column with `draw` shows a control instead of lines. U2 removed `loading-rows.tsx`: every page has its own skeleton.
- `seen-after-a-moment` and `seen-when-slow` in `src/app/globals.css` — a skeleton shows after 250 ms, "Updating…" after 2 s. Not behind `motion-safe`, because a wait is no movement.
- `message.tsx` — `Message`, the look of success, information (`progress`), warning and error (`problem`): an icon and a frame that differ without colour, and a hidden word for screen readers. `title` is the bold first line, `detail` the second. A result that is not known is a `warning`. The tone `sending` is a quiet line with a spinner and no box; `roomFor` keeps the place of the answer.
- `notice.tsx` — announces a `Message` and takes the focus. It cuts the first line from the text (`shared/utils/title-and-detail.ts`); a `warning` starts with "Result not known".
- `request-problem.tsx` — with `kept` the content is still on the page, so the message is a warning and the button stays while it tries again. Without it, `focusAfter` gets the focus when the message goes. What the server answered for good (no access, not found, signed out) is information and no error. `words` (U2) are the page's own words for `403` and `404`, which know who has access. Without `onRetry` there is no button, for a page that has one of its own.
- `button.tsx` — `pending` and `pendingWords`: a spinner and a word, the same width, the focus stays and a click does nothing. The guard against a second request stays with the code that sends.
- `empty-state.tsx`, `field-problem.tsx`, `updating.tsx` — an empty place, the problem of one field, a slow reload. `UpdatingBeside` (U2) puts "Updating…" beside a count, where it moves nothing.
- `spinner.tsx` — the only spinner, in three sizes: `small` beside a label, `normal` in buttons, `large` in the line of a decision that is sent. Always beside words, and never alone for a page that loads: that has a skeleton.
- `modal.tsx` — `warning` says below the description what would be lost. `locked` keeps the dialog open while its request is on its way. After a confirmation the focus goes back to the opener, unless something has taken it (U3). `ModalProgress` (U3) is the live region of a dialog that waits: it announces the word of the button, and says when the answer is slow.
- `reason-dialog.tsx` (U3) — locked while `sending`, until the answer or until it is slow (`shared/hooks/use-is-slow.ts`).
- `tab-list.tsx` — the small gaps are only for less than 390 px.
