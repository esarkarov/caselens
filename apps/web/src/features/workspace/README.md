# Web feature: workspace

The investigation workspace: run controls, live activity, the agent-built case view and the session's actions ([ADR 0012](../../../../../docs/adr/0012-browser-session-stream.md), [ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)).

Every file has a folder for its responsibility ([ADR 0016](../../../../../docs/adr/0016-web-responsibility-folders.md), [folder standard](../../../../../docs/architecture/frontend/folder-and-coding-standard.md)). Only `index.ts` and this file stand at the root.

The folders:

- `services/` — the commands of the case view, without React: what guards against a second request, and the factory that connects it to the requests.
- `models/` — types only: a command before it is sent, its outcome and its notice, a request that waits for its answer, the problem of a run command, a reached run cap and the state of the connection.
- `utils/` — rules and the words that follow from them, pure code, and `passages.ts`, which reaches into the page once. A rule here is for display and workflow only: the server decides permissions, limits, money and execution.
- `api/` — communication with the server, without React: requests, query keys and options, the event stream and what follows it, the sending of a command, and the mapping of a failed request to an outcome. `send-command.ts` and `session-stream.ts` take their transport as arguments.
- `hooks/` — what needs React: the live session, the commands of the case view and of a run, the actions read, the renderer host, the doubted replies and the pane layout.
- `testing/` — the test double for `EventSource`, the tests of the whole screen and the test of the formats.
- `components/` — the screen. It uses hooks, `models/`, `utils/` and the query options of `api/session-reads.ts`, never a request.

No folder has an `index.ts`: import the file itself.

What the files do:

- `api/session-stream.ts` — the connection state machine (no React): open, close, backoff, resync from the snapshot. It reports every applied event to `onEvent`.
- `hooks/use-session-stream.ts` — binds it, the renderer's sequencer and surface store, and the snapshot query to React. `action.result` and `approval.updated` refresh the actions read.
- `hooks/use-workspace-commands.ts` — what the case view dispatches. `action` routes go to `POST /sessions/:id/actions` with `{idempotencyKey, surfaceId, elementId, args, surfaceRev}` read from the stored surface; `agent` routes go to `POST /sessions/:id/interactions` with the renderer's `Interaction`. A click gets a new idempotency key (`crypto.randomUUID()`), the same key while it is retried after no answer, and a new one after any answer. After every answer `describeAction` gets a new identity, so the cards forget what they said themselves and ask for the effect again, and focus moves to the answer. The view is not mounted again: an edited reply keeps its text (M12c). It holds what the person sees; what guards a request is in the service. After an unexpected error it passes the error on and says that the result is not known, in the notice or in the open dialog of a rejection. If nothing was sent, it claims no result.
- `services/workspace-command-service.ts` — sends one command at a time: an action, an agent card, a retry or the rejection of a proposal. It alone holds the request without a final answer with its key, the offers that the server settled, and whether a request is on its way. After an unexpected error it is free again, keeps the request and its key, and passes the error on. `services/create-workspace-command-service.ts` connects it to the real requests; the hook calls it once for each mounted case view.
- `api/send-command.ts` — sends one request of the service and returns its outcome. After a `409` it reads the session once and never sends again. The request itself is `models/pending-request.ts`; the service settles its key.
- `models/command-outcome.ts` — every outcome of a command; `utils/explain-command.ts` puts each in plain words and says what a `409` means after a fresh read. `api/command-error.ts` maps a failed request to one of these outcomes. Only `executed` is shown as done; `202` is in progress; `403 action_denied` gives the denial reason; a `409` is explained from a fresh read (stale card, already requested, closed case, reused key). An offer the server denied, refused or lists as blocked is not sent again, and its card gets the reason instead of an effect summary, so it cannot be approved.
- `entities/session/utils/offer.ts` — which action a card on the stored surface offers, and when two offers are the same.
- `utils/offer-refusal.ts` — the words why the server would not take an offer now ("Already done on …", "Already requested: …", "Not available: …"). The card and "Server check" both use it, so they never disagree (M13c).
- `utils/listed-offer.ts` — what a read of the actions lists for exactly the offer of a card. The caller checks the revision of the view, where it matters.
- `models/run-command-problem.ts` — why a start, a retry or a cancel of a run did not go through. `api/run-command-error.ts` reads it from a failed request, and `utils/explain-run-command.ts` has the plain words.
- `utils/request-content.ts` — what a request holds: the reason typed for a reject, the card's rationale, when two requests have the same content, the id that a repeat keeps, and the offer that an outcome settles. The service decides with it.
- `hooks/use-renderer-host.ts` — the renderer host: dataset pages, policy clauses (read through `@/entities/policy`) and the commands above. `describeAction` returns the server-written summary of an offer that is not blocked, `{ unavailable }` with the reason of one that is, or null without a view. It gets a new identity when a reason changes in the actions read, so an open card follows a request that settles.
- `entities/session/api/session.ts` — the session, actions and dataset page reads with their keys, and `readLogPage`, one page of the log. The replay uses them too.
- `hooks/use-session-actions.ts` — the actions read, polled every 5 seconds while a request is `executing` or `pending_approval`, and every 15 seconds while a proposal can still be decided.
- `api/session-commands.ts` — the action, interaction and rejection requests.
- `api/session-reads.ts` — the snapshot and log queries with their keys. `api/runs.ts` — the requests that start, cancel and retry a run.
- `components/` — the case workspace, run controls, run activity and the actions panel: the session's offers and requests as the server records them, with server-written summaries, statuses and reasons. Nothing on the agent's surface feeds it.
- `testing/fake-event-source.ts` — the test double for `EventSource`. `testing/unexpected-errors.ts` — causes an unexpected error in a test and collects what reaches the page unhandled.

The model never emits React or HTML: only validated catalog data reaches the renderer. Server and model text is rendered as text; links go through the renderer's `safeHref`, and the web app allows no external link host.

A reject, from the `ApprovalCard` or from the actions panel's "Reject this request", opens `components/reject-dialog.tsx`, which asks for a required reason (at most 500 characters) and sends `{ actionId, reason }` through the interactions route; Escape cancels and sends nothing. If the card no longer offers what the person chose to reject, nothing is sent either, and the notice says that the card changed. The `DraftEditor` also takes its effect summary from `describeAction`, so a blocked draft can't be sent.

A `429` (P7-S2) on a command is the `rate_limited` outcome: nothing is shown as done, the wait comes from `Retry-After`, and the request is kept for "Retry the request" with the same idempotency key. On the event stream a `429` closes the browser's `EventSource` like any answer that is not a stream; `api/session-stream.ts` then reads the snapshot and reconnects later from the last applied event, with its backoff, for as long as the run is active (`api/session-stream.test.ts`, "waits out a 429 on a reconnect").

A `429` that names an organization cap (P7-S6, `api/run-cap-answer.ts`) is the `run_cap` outcome, not `rate_limited`: "Not started: your organization has reached its daily limit of agent runs, so no run was started. Runs can start again on … at 00:00 UTC.", with the date from `Retry-After`, on the question form, the retry button and every agent-routed card. It is not kept for Retry. `api/run-cap-answer.ts` recognises the API's two fixed messages, so a change to them in `apps/api/src/features/runs/caps.ts` must be made here too.

A command or run control whose CSRF token was refused (P7-S3) is the `not_verified` outcome: nothing is shown as done, the person is asked to reload the page, and nothing is sent again (it is not kept for Retry).

A server that is unavailable (UI milestone M0): a `503` with the API's own error body on a run start, a retry or an agent-routed card says "Not started" or "Not sent", "Nothing was started" or "Nothing was sent", because the API raises it only before a run start writes anything. Any other `502`, `503` or `504`, and every one on an action or a cancel, says "The server is unavailable right now, so the result is not known. Check the case before you try again." Both are kept for Retry with the same key; nothing is retried by itself. The question field and a reply draft on the case view mark unsent text for sign-out (`useUnsentWarning`).

Error reasons and a `500` (UI milestone M9): when that `503` carries `reason: 'prices_not_set'`, a run start or retry says "Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model." and an agent card says "Not sent: …" (the `prices_not_set` outcome, kept for Retry). A cancel or an action never says it. A `500` on any command, or an answer that breaks the contract, is the `server_error` outcome, "The server had an error, so the result is not known. Check the case before you try again.", also kept for Retry with the same key. A run start, a retry or a cancel that gets no answer at all says "No answer from the server, so the result is not known. Check the case before you try again." Trying again is safe: the same question keeps its `clientMsgId` while the page stays open, and the server refuses a second retry or cancel with a `409`. A command that waits keeps its answer when another one is pressed.

Who made the case view (UI milestone M9b): `entities/session/constants/surface-captions.ts` holds the captions, `utils/awaiting-user-word.ts` the run word for `awaiting_user`, and `api/surface-origin.ts` `trackSurfaceOrigin`, which wraps the surface store and the sequencer so that a new view shows under `unknown` until its origin is applied. `hooks/use-session-stream.ts` returns `surfaceOrigin`; the case view shows the caption above it, and the run controls name an `awaiting_user` run after the view on screen ("Ready for you to review", "Finished without the AI model" or "Finished"). The replay takes `SURFACE_CAPTIONS` from `@/entities/session/rules`.

The workspace links to the case's log and replay, which the `audit` feature owns. What both features use of a session is in `entities/session`: queries and components through `@/entities/session`, rules through `@/entities/session/rules`. `index.ts` exports only `CaseWorkspace`. The policy clause read is in `@/entities/policy`.

Application shell (UI milestone M11): the case page is `main#content` in the shell's page frame; the breadcrumb "Cases / HG-1001" (`@/entities/case`) replaces "All cases", and "Log and replay" stays. Once the case has loaded, `usePageReference` puts its reference in the phone's top bar and the title, "HG-1001 · CaseLens", never the subject.

Panes (UI milestone M12a; replaces the run controls, run activity and single column described above):

- `components/case-workspace.tsx` loads the case and its session and draws the header; `components/investigation.tsx` is the live part: `session-status.tsx` (the header's run word, trouble with the updates, the result of an action, "Try again" for the server check) and the panes.
- `components/workspace-panes.tsx` draws each pane once and hides it with CSS only; `hooks/use-pane-layout.ts` measures which tab roles fit. Nothing is unmounted by a tab, a resize or the sidebar.
- `components/record-pane.tsx` is "From the server, not the agent.": `actions-panel.tsx` (server check and requests), the case's facts, what the agent read, and `refund-limits.tsx`. `utils/order-currency.ts` says when the order's currency is known.
- `components/activity-pane.tsx` has the question form, the latest run with its reply once, and the earlier runs. Tool names, phase ids and error codes are only in "Technical details". `utils/bold-marks.ts` leaves out paired `**` in the agent's sentences, for display only: the stored text and the case log stay exact, and there is no markdown renderer (M13c).
- `components/case-view.tsx` has the states of the case view: none yet, being built, present, and ended without one.
- `entities/session/utils/message-author.ts` decides who wrote a sentence from the log, never from its words; the `audit` feature uses it too. `api/run-events.ts` keeps the latest run's events, and `utils/run-activity.ts` puts lookups into words. `hooks/use-run-commands.ts` starts, retries and cancels a run, and sends each command once for two fast clicks.
- `api/session-stream.ts`: when no run is active, the end of a stream is not reported as trouble.

Decisions (UI milestone M12b):

- `components/case-header.tsx` is the header: reference and subject, type, status, run word, "Log and replay", the result of an action, and `components/reading-line.tsx`, which leads to the warnings and to every decision still open.
- `utils/reading-order.ts` finds warnings (a `Text` with tone `warning`) and the reading order in the surface document. `utils/passages.ts` moves the view and the focus to a passage. `components/passage-link.tsx` is the link in marker colours.
- `components/approve-dialog.tsx`: Approve in a card asks first. `hooks/use-workspace-commands.ts` holds the waiting approval (`approving`) and sends it only if the view still has the same revision and offer. Cancel sends nothing and lets the cards ask for their effect again without a new mount.
- `utils/explain-command.ts` names the action in every answer, with the server's summary: "Done: Refund 6.00 USD on order ORD-8F3A21."
- `hooks/use-renderer-host.ts` keeps the data loaders when only the commands are new; otherwise every table would load again.
- `api/session-stream.ts`: a run counts as active from the moment the server accepted the command that starts it; its snapshot read ends after 10 seconds; "Updates paused" stays until an event or a complete snapshot arrives.

Corrections (UI milestone M12c):

- `components/actions-panel.tsx` lists the proposals in the order of the view; those that are not on the screen come last. It takes nothing else from the view.
- `components/case-header.tsx` puts the status under the title when the two do not fit on one line.
- Server texts in the reading line, the record pane and dialogs go through `shared/ui/unbroken.tsx`.

Words and dates (UI milestone M13):

- The texts of the activity pane go through `unbroken()` too.
- `testing/formats.test.tsx` holds the renderer's dates and amounts to those of `shared/utils/utc-time.ts` and `money.ts`.

What the agent read (UI milestone M13b):

- `utils/run-activity.ts` says which rows the agent saw and whether text was cut, from the event itself. An event without `previewRows` is from an older run and keeps "The agent saw the first 5".

Reject and cut text (UI milestone M14):

- A card shows neither Approve nor Reject while `describeAction` returns `{ unavailable }`, for every reason. A waiting request is rejected with "Reject this request" under Requests in the Record pane.
- `hooks/use-workspace-commands.ts`: a Reject clicked just before the card learns that its action was already requested opens no dialog and sends nothing. The notice gives the reason of `utils/offer-refusal.ts` and, for a waiting request, leads to the Record pane.
- `components/approve-dialog.tsx`: when the card lost its buttons while the dialog was open, Cancel leads to the card.
- `utils/rejection-end.ts` says what became of a request while its reason was being typed; the dialog then keeps the text to copy. A reason that the server did not take stays under the notice (`session-status.tsx`) until the next command goes out.
- `utils/run-activity.ts` gives each note of a lookup apart, and `record-pane.tsx` marks the one about the customer's own words.

Rejected proposals (B113, 2026-12-27; replaces "sends `{ actionId, reason }` through the interactions route" above for a card):

- Reject on a card goes to `POST /sessions/:id/actions/decline`; "Reject this request" in the Record pane keeps the interactions route. The card's dialog stays open until the server has stored the rejection, and `utils/decline-problem.ts` and `api/decline-error.ts` say why it did not. The same reason is sent again as the same request.
- `entities/session/utils/find-rejection.ts` finds the stored action behind a replaced card and decides whether the next run is still to be told. It has to match the text that `apps/api/src/features/actions/decline.ts` writes.
- `entities/session/components/rejected-proposal.tsx` shows it in the margin of a person, in the case view and the replay. A text of that form without a stored action is not shown.
- `hooks/use-session-actions.ts` also reads every 15 seconds while a proposal can still be decided, for a rejection by another person.

A reply written before a rejection (2026-12-27):

- `utils/reply-doubt.ts` finds a reply that can still be sent beside a proposal that was rejected, or beside a request from this view that an approver rejected, that expired or that the requester withdrew. It never reads the reply's words.
- `hooks/use-doubted-replies.ts` asks the session's log which came first, the reply or the decision, and reads it only when both exist. When the log cannot be read, a proposal that the view shows as rejected keeps its warning and a request gets none.
- `entities/session/components/reply-warning.tsx` is the marked sentence under the decision. It counts in "Read first" and blocks nothing. Only `components/investigation.tsx` gives it something to say, so the replay stays without it.

Loading and failures (U2, 2027-01-01):

- `components/workspace-skeleton.tsx` has the shape of the header and of each pane. A run never has a skeleton: it shows its real phases.
- A failed later read of the case, the server check or the refund limits keeps what is on the page, with a warning and "Try again" for that read only.
- A run command that failed is a message beside its button. `toneOfRunCommandProblem` in `utils/explain-run-command.ts` gives its tone: a result that is not known is a warning, a run that somebody else already changed is information.

Commands and the empty case (U3, 2027-01-01):

- `components/no-case-view.tsx` shows "No case view yet." as soon as it is known: from the snapshot, or from a session read in this visit that has no event (`lastSeq` 0). Until then the middle pane has the shape of a view. A kept session is not trusted, because it may be older than the first run.
- "Reject this request" says "Rejecting…" on the button of that request while the rejection is sent.
- The dialog of a rejected proposal is locked while it is sent, for at most 10 seconds. Closed after that, the request runs on and the page says what became of it. A reason that was not stored, or perhaps not, stays below the notice to be copied (`unsentReason`, `reasonInDoubt`).

Replies and new runs (U4, 2027-01-01):

- `components/approve-dialog.tsx` also confirms a reply: `PendingApproval` is an `action` or a `reply`, and the reply has its whole text in a region that scrolls. A note is sent without a question.
- `hooks/use-run-question.ts` gives `beforeRun`, which `components/investigation.tsx` puts before every command that starts a run; `components/start-run-dialog.tsx` is the one dialog for all of them. `useWorkspaceCommands` takes it as a parameter.
- `unsentChanges` in `utils/passages.ts` counts the replies, notes and forms that the renderer marks as changed. Content that the request about to go out sends as it stands does not count, nor do the answers of a form that the server has accepted (`accepted` of the same hook). `utils/explain-unsent-changes.ts` names what has changes.
- A retry asks only when the kept request starts a run (`pendingInteraction` of the service), and sends the same id.

Waiting for the answer (B150, 2027-01-01):

- The dialog of Approve and of a reply stays open until the answer, locked for at most 10 seconds. Every answer closes it and is shown in the header. Closed early, the request runs on: `approving.inProgress` gives the line "In progress: …" in `session-status.tsx`, which takes the focus, and the cards stay locked.
- After these 10 seconds "Cancel" says "Close" in this dialog and in that of a rejected proposal, because it does not stop the request. It is the same button, so the focus stays.
- A command that goes out removes the notice and the retry button of an earlier one. A retry keeps its own button and the words that explain it.
- `offerUnderway` of `hooks/use-workspace-commands.ts` is the offer whose decision is on its way, until the list of actions was read again. `components/reading-line.tsx` leaves it out.
- A rejected proposal whose dialog was closed early has the same line (`rejecting.inProgress`), in words that say it is being rejected, not run.

Other runs hold the ceiling (B153, 2027-01-02): a `429` with the reason `other_runs_active` is the `run_cap` outcome with the cap `other_runs`. `api/run-cap-answer.ts` knows it by the reason, not by its text, and no time is shown.
