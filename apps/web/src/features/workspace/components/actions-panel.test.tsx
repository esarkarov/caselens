import {
  ActionRequest,
  DenialReason,
  Interaction,
  newId,
  type ActionRecord,
  type ActionStatus,
  type SessionActionsResponse,
  type SessionSnapshot,
  type Surface,
} from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionActionsQuery } from '@/entities/session';
import { DENIAL_WORDS } from '@/shared/constants/action-words';

import { POLL_INTERVAL_MS } from '../hooks/use-session-actions';
import { FakeEventSource, caseRecord, sessionId, snapshot } from '../testing/fake-event-source';
import { breakReadingOf418, unhandledDuring } from '../testing/unexpected-errors';
import { ActionsPanel } from './actions-panel';
import { Investigation } from './investigation';

type Answer = readonly [number, unknown];

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  readonly body: unknown;
}

const SURFACE_ID = 'case-view';
const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 5700, currency: 'EUR' },
} as const;
const REPLY_BODY = 'We refunded the order in full.';
const REFUND_SUMMARY = 'Refund 57.00 EUR on order HG-1002';
const REPLY_SUMMARY = 'Send this email reply to the customer';
const REJECTED = `Rejected: ${REFUND_SUMMARY}. Nothing ran, and the agent was told your reason.`;
const DECLINED = `Proposal rejected: ${REFUND_SUMMARY}. Your reason is stored. Nothing ran, and no run was started.`;
const RATIONALE = 'The parcel arrived nine days late.';
const NOT_KNOWN =
  'The server is unavailable right now, so the result is not known. Check the case before you try again.';

const sent: Sent[] = [];
const server: {
  snapshot: SessionSnapshot;
  actions: SessionActionsResponse;
  onAction: (body: unknown) => Answer | Promise<Answer>;
  onInteraction: (body: unknown) => Answer | Promise<Answer>;
  onDecline: (body: unknown) => Answer;
} = {
  snapshot: snapshot(0),
  actions: { surfaceRev: null, offers: [], actions: [] },
  onAction: () => [500, {}],
  onInteraction: () => [500, {}],
  onDecline: () => [500, {}],
};

function surface(rev: number, replyBody = REPLY_BODY): Surface {
  return {
    schemaVersion: 1,
    catalogVersion: '2026.12',
    surfaceId: SURFACE_ID,
    rev,
    root: 'root',
    elements: {
      root: {
        id: 'root',
        type: 'Stack',
        v: 1,
        props: {},
        children: ['refund', 'reply', 'facts', 'links'],
      },
      refund: {
        id: 'refund',
        type: 'ApprovalCard',
        v: 1,
        props: { title: 'Refund the order', rationale: RATIONALE, action: REFUND },
      },
      reply: {
        id: 'reply',
        type: 'DraftEditor',
        v: 1,
        props: {
          title: 'Reply',
          channel: 'email',
          action: { actionId: 'sendReply', args: { body: replyBody } },
        },
      },
      facts: {
        id: 'facts',
        type: 'Form',
        v: 1,
        props: {
          title: 'Missing facts',
          statePath: '/facts',
          fields: [{ kind: 'text', name: 'trackingNumber', label: 'Tracking number' }],
          submitLabel: 'Send answers',
        },
      },
      links: {
        id: 'links',
        type: 'KeyValueList',
        v: 1,
        props: {
          items: [
            {
              label: 'Carrier page',
              value: { kind: 'link', text: 'Track parcel', href: 'https://carrier.example/t' },
            },
          ],
        },
      },
    },
    state: {},
  };
}

function offers(
  rev: number,
  blocked: SessionActionsResponse['offers'][number]['blocked'] = null,
  replyBody = REPLY_BODY,
): SessionActionsResponse {
  return {
    surfaceRev: rev,
    offers: [
      {
        elementId: 'refund',
        ...REFUND,
        summary: REFUND_SUMMARY,
        requiredRole: null,
        blocked,
      },
      {
        elementId: 'reply',
        actionId: 'sendReply',
        args: { body: replyBody },
        summary: REPLY_SUMMARY,
        requiredRole: null,
        blocked,
      },
    ],
    actions: [],
  };
}

function record(status: ActionStatus, patch: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: newId('actionRecord'),
    sessionId,
    elementId: 'refund',
    ...REFUND,
    status,
    summary: REFUND_SUMMARY,
    requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
    createdAt: '2026-12-11T09:00:00.000Z',
    executedAt: status === 'executed' ? '2026-12-11T09:00:01.000Z' : null,
    denialReason: null,
    decisionReason: null,
    approval: null,
    ...patch,
  };
}

const requested = (status: ActionStatus) => (): SessionActionsResponse => ({
  ...offers(1, 'already_requested'),
  actions: [
    record(status),
    record(status, {
      elementId: 'reply',
      actionId: 'sendReply',
      args: { body: REPLY_BODY },
      summary: REPLY_SUMMARY,
    }),
  ],
});
const refusedFor =
  (blocked: NonNullable<SessionActionsResponse['offers'][number]['blocked']>) => () =>
    offers(1, blocked);

const refused = (status: number, code: string, message = 'Refused'): Answer => [
  status,
  { error: { code, message, requestId: 'r' } },
];
const refusedBecause = (reason: unknown): Answer => [
  503,
  { error: { code: 'service_unavailable', message: 'Refused', requestId: 'r', reason } },
];
const SERVER_ERROR =
  'The server had an error, so the result is not known. Check the case before you try again.';

const answered = (status: ActionStatus): Answer => [
  status === 'executing' || status === 'pending_approval' ? 202 : 200,
  { action: record(status) },
];

const started = (): Answer => [
  202,
  {
    run: {
      id: newId('run'),
      sessionId,
      status: 'queued',
      phase: null,
      errorCode: null,
      startedAt: '2026-12-11T09:00:00.000Z',
      finishedAt: null,
    },
    messageId: newId('message'),
    duplicate: false,
  },
];

function mount(rev = 1, view: Surface = surface(rev)): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.snapshot = snapshot(1, null, { surface: view });
  render(
    <QueryClientProvider client={client}>
      <Investigation sessionId={sessionId} snapshot={server.snapshot} caseRecord={caseRecord} />
    </QueryClientProvider>,
  );
  return client;
}

function show(...what: Parameters<typeof mount>) {
  mount(...what);
  return userEvent.setup();
}

const posted = (suffix: string) =>
  sent.filter((request) => request.method === 'POST' && request.path.endsWith(suffix));
const actionBodies = () => posted('/actions').map((request) => ActionRequest.parse(request.body));
const reads = () =>
  sent.filter((request) => request.method === 'GET' && request.path.endsWith('/actions'));
const result = () => screen.getByRole('status', { name: 'Action result' });
const panel = () => screen.getByRole('region', { name: 'Record' });

/** A card's button that can't be used stays focusable, so only `aria-disabled` says so. */
const expectRefused = (button: HTMLElement) => {
  expect(button).toHaveAttribute('aria-disabled', 'true');
};

async function usable(name: string | RegExp) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => {
    expect(button).not.toHaveAttribute('aria-disabled');
  });
  return button;
}

const confirmApprove = () =>
  within(screen.getByRole('dialog', { name: `${REFUND_SUMMARY}?` })).getByRole('button', {
    name: 'Approve',
  });

async function approve(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await usable(`Approve ${REFUND_SUMMARY}`));
  expect(posted('/actions').filter(({ body }) => isRefund(body))).toHaveLength(0);
  await user.click(confirmApprove());
}

const isRefund = (body: unknown) => ActionRequest.parse(body).elementId === 'refund';

const sendButton = () => screen.getByRole('button', { name: 'Send reply…' });

async function sendDraft(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await usable('Send reply…'));
  const asked = screen.getByRole('dialog', { name: 'Send this reply to the customer?' });
  await user.click(within(asked).getByRole('button', { name: 'Send reply' }));
}

const ANSWERED = 'Not available: the server already answered this proposal.';

async function draftUnavailable(reason = ANSWERED) {
  const draft = screen.getByRole('region', { name: 'Reply' });
  await waitFor(() => {
    expect(within(draft).getByText(reason)).toBeInTheDocument();
  });
  expectRefused(sendButton());
}

const refundCard = () => screen.getByRole('region', { name: 'Refund the order' });

/** A card whose action the server would not take shows its reason and neither Approve nor Reject. */
const expectNoButtons = () =>
  waitFor(() => {
    expect(within(refundCard()).queryAllByRole('button')).toEqual([]);
  });

/** A card rejects a proposal, the Record pane a request that is waiting. */
type RejectSource = 'card' | 'panel';
const NOUNS = { card: 'proposal', panel: 'request' } as const;

const dialog = (source: RejectSource = 'panel') =>
  screen.getByRole('dialog', { name: `Reject this ${NOUNS[source]}?` });
const confirmReject = (source: RejectSource) =>
  within(dialog(source)).getByRole('button', { name: `Reject ${NOUNS[source]}` });

async function giveReason(
  user: ReturnType<typeof userEvent.setup>,
  reason: string,
  source: RejectSource = 'panel',
) {
  await user.type(within(await screen.findByRole('dialog')).getByLabelText('Reason'), reason);
  await user.click(confirmReject(source));
}

const declined = (): Answer => [200, { action: record('rejected') }];

async function announced(text: string) {
  await waitFor(() => {
    expect(result()).toHaveTextContent(text);
  });
}

describe('workspace actions', () => {
  beforeEach(() => {
    sent.length = 0;
    FakeEventSource.instances = [];
    server.actions = offers(1);
    server.onAction = () => [500, {}];
    server.onInteraction = () => [500, {}];
    server.onDecline = () => [500, {}];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const text = await request.text();
        const path = new URL(request.url).pathname;
        const body = text === '' ? null : (JSON.parse(text) as unknown);
        sent.push({ method: request.method, path, headers: request.headers, body });
        let answer: Answer;
        if (request.method === 'POST' && path.endsWith('/actions')) {
          answer = await server.onAction(body);
        } else if (request.method === 'POST' && path.endsWith('/interactions')) {
          answer = await server.onInteraction(body);
        } else if (request.method === 'POST' && path.endsWith('/actions/decline')) {
          answer = server.onDecline(body);
        } else if (path.endsWith('/actions')) {
          answer = [200, server.actions];
        } else {
          answer = [200, server.snapshot];
        }
        const [status, payload] = answer;
        return new Response(JSON.stringify(payload), {
          status,
          headers: {
            'content-type': 'application/json',
            ...(status === 429 ? { 'retry-after': '90' } : {}),
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('names a 429 and its wait, shows nothing as done, and keeps the same request for a retry', async () => {
    const user = show();
    const answers: (() => Answer)[] = [
      () => refused(429, 'too_many_requests'),
      () => answered('executed'),
    ];
    server.onAction = () => answers.shift()?.() ?? [500, {}];

    await approve(user);
    await announced(
      'Not done: too many requests in a short time, so the server did nothing. Retry in 2 minutes.',
    );
    expect(result()).not.toHaveTextContent(/done\./i);
    await user.click(screen.getByRole('button', { name: 'Retry the request' }));
    await announced(`Done: ${REFUND_SUMMARY}.`);

    const keys = actionBodies().map((body) => body.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  describe('after an unexpected error', () => {
    const BROKEN = new Error('Internal detail');
    const UNEXPECTED =
      'Something went wrong, so the result is not known. Check the case before you try again.';
    let repair: () => void = () => undefined;

    afterEach(() => {
      repair();
      vi.restoreAllMocks();
    });

    it('says that the result is not known, moves focus there, and offers the same request again', async () => {
      repair = breakReadingOf418(BROKEN);
      const user = show();
      const answers = [() => refused(418, 'bad_request'), () => answered('executed')];
      server.onAction = () => answers.shift()?.() ?? [500, {}];

      const errors = await unhandledDuring(async () => {
        await approve(user);
        await announced(UNEXPECTED);
      });

      expect(errors).toEqual([BROKEN]);
      expect(result()).toHaveFocus();
      expect(document.body).not.toHaveTextContent(BROKEN.message);
      await user.click(screen.getByRole('button', { name: 'Retry the request' }));
      await announced(`Done: ${REFUND_SUMMARY}.`);
      const keys = actionBodies().map((body) => body.idempotencyKey);
      expect(keys).toHaveLength(2);
      expect(keys[1]).toBe(keys[0]);
    });

    it('claims no result when nothing was sent, and leaves the card free', async () => {
      const user = show();
      await user.click(await usable(`Approve ${REFUND_SUMMARY}`));
      vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementationOnce(() => {
        throw BROKEN;
      });

      const errors = await unhandledDuring(() => user.click(confirmApprove()));

      expect(errors).toEqual([BROKEN]);
      expect(posted('/actions')).toEqual([]);
      expect(result()).toBeEmptyDOMElement();
      expect(screen.queryByRole('button', { name: 'Retry the request' })).toBeNull();
      await usable(`Approve ${REFUND_SUMMARY}`);
    });
  });

  it('requests an action with the strict body taken from the stored surface', async () => {
    const user = show();
    server.onAction = () => answered('executed');

    await approve(user);

    await announced(`Done: ${REFUND_SUMMARY}.`);
    const [request] = posted('/actions');
    expect(request?.path).toBe(`/api/v1/sessions/${sessionId}/actions`);
    expect(request?.headers.has('idempotency-key')).toBe(false);
    const body = ActionRequest.parse(request?.body);
    expect(Object.keys(request?.body ?? {}).sort()).toEqual([
      'args',
      'elementId',
      'idempotencyKey',
      'surfaceId',
      'surfaceRev',
    ]);
    expect(body).toEqual({
      idempotencyKey: body.idempotencyKey,
      surfaceId: SURFACE_ID,
      elementId: 'refund',
      args: REFUND.args,
      surfaceRev: 1,
    });
    expect(posted('/interactions')).toEqual([]);
  });

  it.each([
    ['pending_approval', `Waiting for approval: ${REFUND_SUMMARY}. Nothing has run yet.`],
    ['executing', `In progress: ${REFUND_SUMMARY}. The result is not known yet.`],
    ['failed', `Failed: ${REFUND_SUMMARY}. Nothing changed. You can try it again.`],
    ['rejected', `Not done: ${REFUND_SUMMARY}. This request was rejected.`],
    ['expired', `Not done: ${REFUND_SUMMARY}. This request was expired.`],
  ] as const)('says what a %s answer means and never claims success', async (status, text) => {
    const user = show();
    server.onAction = () => answered(status);

    await approve(user);

    await announced(text);
    expect(result()).not.toHaveTextContent(/done\./i);
  });

  it.each([
    [
      '403 with a denial reason',
      () => refused(403, 'action_denied', 'The action was denied: exceeds_every_limit'),
      `Not done: ${REFUND_SUMMARY}. The server denied it because the amount is above every approval limit.`,
    ],
    [
      '403 with an unknown reason',
      () => refused(403, 'action_denied', 'The action was denied: something new'),
      `Not done: ${REFUND_SUMMARY}. The server denied it.`,
    ],
    ['403 for the role', () => refused(403, 'forbidden'), 'Not done: your role cannot do this.'],
    [
      '403 for a refused CSRF token',
      () =>
        refused(
          403,
          'forbidden',
          'The request could not be verified. Reload the page and try again.',
        ),
      'Not done: this page is out of date. Reload the page, then try again.',
    ],
    [
      '409 for a stale revision',
      () => {
        server.actions = offers(2);
        return refused(409, 'conflict');
      },
      'Not done: the card changed since you saw it.',
    ],
    [
      '409 for an offer already taken',
      () => {
        server.actions = offers(1, 'already_requested');
        return refused(409, 'conflict');
      },
      'Not done: this action was already requested.',
    ],
    [
      '409 for a closed case',
      () => {
        server.actions = offers(1, 'case_closed');
        return refused(409, 'conflict');
      },
      'Not done: the case is closed.',
    ],
    [
      '409 for a reused key',
      () => refused(409, 'conflict'),
      'Not done: the server refused a repeated request.',
    ],
    ['404', () => refused(404, 'not_found'), 'Not done: this proposal no longer exists.'],
    [
      '400',
      () => refused(400, 'validation_failed'),
      'Not done: the proposed values changed. Review the updated view.',
    ],
    ['401', () => refused(401, 'unauthenticated'), 'Not done: you are signed out.'],
    ['503 in the error body', () => refused(503, 'service_unavailable'), NOT_KNOWN],
    [
      '503 with the price reason, which no action raises',
      () => refusedBecause('prices_not_set'),
      NOT_KNOWN,
    ],
    ['503 without the error body', (): Answer => [503, ''], NOT_KNOWN],
    ['504 without the error body', (): Answer => [504, ''], NOT_KNOWN],
    ['500', () => refused(500, 'internal_error'), SERVER_ERROR],
  ] as const)('explains a %s without claiming success', async (_, answer, text) => {
    const user = show();
    server.onAction = answer;

    await approve(user);

    await announced(text);
    expect(result()).not.toHaveTextContent(/done\./i);
    expect(posted('/actions')).toHaveLength(1);
  });

  it('keeps a denied offer from being sent again', async () => {
    const user = show();
    server.onAction = () => refused(403, 'action_denied', 'The action was denied: unknown_target');

    await sendDraft(user);
    await announced('could not be found');

    await draftUnavailable();
    await user.click(sendButton());
    expect(posted('/actions')).toHaveLength(1);
  });

  it('disables approval of a denied offer once the server answered', async () => {
    const user = show();
    server.onAction = () => refused(403, 'action_denied', 'The action was denied: unknown_target');

    await approve(user);
    await announced('could not be found');

    await expectNoButtons();
    expect(refundCard()).toHaveTextContent(ANSWERED);
  });

  it('keeps an offer the requester rejected from being approved', async () => {
    const user = show();
    server.onDecline = declined;
    await usable(`Approve ${REFUND_SUMMARY}`);

    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await giveReason(user, 'Wrong order', 'card');

    await announced(DECLINED);
    expect(posted('/interactions')).toEqual([]);
    expect(Interaction.parse(posted('/actions/decline')[0]?.body)).toMatchObject({
      elementId: 'refund',
      event: 'reject',
      route: 'agent',
      payload: { actionId: REFUND.actionId, reason: 'Wrong order' },
    });
    await expectNoButtons();
    expect(posted('/actions')).toEqual([]);
  });

  it('offers nothing for an offer the server lists as taken', async () => {
    server.actions = offers(1, 'already_requested');
    const user = show();

    const refundTaken = `Already requested: ${REFUND_SUMMARY}.`;
    const replyTaken = `Already requested: ${REPLY_SUMMARY}.`;
    const listed = await within(panel()).findByRole('list', { name: 'Proposed actions' });
    expect(listed).toHaveTextContent(refundTaken);
    expect(listed).toHaveTextContent(replyTaken);
    await waitFor(() => {
      expect(refundCard()).toHaveTextContent(refundTaken);
    });
    await expectNoButtons();
    await draftUnavailable(replyTaken);
    await user.click(sendButton());

    expect(posted('/actions')).toEqual([]);
  });

  it.each<[string, () => SessionActionsResponse, (summary: string) => string]>([
    [
      'done',
      requested('executed'),
      (summary) =>
        `Already done on 11 Dec 2026, 09:00 UTC: ${summary}. It cannot be requested again.`,
    ],
    [
      'waiting for approval',
      requested('pending_approval'),
      (summary) => `Already requested: ${summary}. It is waiting for approval.`,
    ],
    [
      'running',
      requested('executing'),
      (summary) => `Already approved: ${summary}. It is being carried out.`,
    ],
    [
      'requested with a status not known',
      refusedFor('already_requested'),
      (summary) => `Already requested: ${summary}.`,
    ],
    ...DenialReason.options.map((reason): [string, () => SessionActionsResponse, () => string] => [
      reason,
      refusedFor(reason),
      () => `Not available: ${DENIAL_WORDS[reason]}.`,
    ]),
    ['case_closed', refusedFor('case_closed'), () => 'Not available: the case is closed.'],
  ])('says the same on both cards and in the server check: %s', async (_what, answer, words) => {
    server.actions = answer();
    const user = show();
    const listed = await within(panel()).findByRole('list', { name: 'Proposed actions' });
    const [refundItem, replyItem] = within(listed).getAllByRole('listitem');

    for (const [region, item, summary] of [
      [refundCard(), refundItem, REFUND_SUMMARY],
      [screen.getByRole('region', { name: 'Reply' }), replyItem, REPLY_SUMMARY],
    ] as const) {
      await waitFor(() => {
        expect(region.querySelector('p')).toHaveTextContent(words(summary));
      });
      expect(region.querySelector('.text-bad')).toBeNull();
      expect(region).not.toHaveTextContent('Effect, written by the server');
      expect(item).toHaveTextContent(words(summary));
      expect(item).not.toHaveTextContent('Can be sent');
    }
    await expectNoButtons();
    expect(sendButton()).toHaveAccessibleDescription(words(REPLY_SUMMARY));
    expectRefused(sendButton());
    await user.click(sendButton());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posted('/actions')).toEqual([]);
    expect(screen.queryByTestId('reading-line')).toBeNull();
  });

  it('says on both what happened to a request while the page is open', async () => {
    server.actions = requested('pending_approval')();
    const client = mount();
    await waitFor(() => {
      expect(refundCard()).toHaveTextContent('It is waiting for approval.');
    });

    server.actions = requested('executed')();
    await act(() => client.invalidateQueries());

    await waitFor(() => {
      expect(refundCard()).toHaveTextContent('Already done on 11 Dec 2026, 09:00 UTC');
    });
    expect(panel()).toHaveTextContent('Already done on 11 Dec 2026, 09:00 UTC');
    await expectNoButtons();

    server.actions = offers(1);
    await act(() => client.invalidateQueries());
    await usable(`Approve ${REFUND_SUMMARY}`);
    await usable('Reject');
    expect(await within(panel()).findAllByText('Can be sent')).toHaveLength(2);
  });

  it('says in the server check too that the server already answered', async () => {
    const user = show();
    server.onDecline = declined;
    await usable(`Approve ${REFUND_SUMMARY}`);
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await giveReason(user, 'Wrong order', 'card');
    await announced(DECLINED);

    await waitFor(() => {
      expect(refundCard()).toHaveTextContent(ANSWERED);
    });
    const [refundItem, replyItem] = within(
      within(panel()).getByRole('list', { name: 'Proposed actions' }),
    ).getAllByRole('listitem');
    expect(refundItem).toHaveTextContent(ANSWERED);
    expect(replyItem).toHaveTextContent('Can be sent');
  });

  it('resends the same key while a click is retried and uses a new one after an answer', async () => {
    const user = show();
    const answers: (() => Answer | Promise<Answer>)[] = [
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => refused(503, 'service_unavailable'),
      () => answered('failed'),
      () => answered('failed'),
    ];
    server.onAction = () => answers.shift()?.() ?? [500, {}];

    await sendDraft(user);
    await announced('No answer from the server, so nothing is shown as done.');
    await user.click(screen.getByRole('button', { name: 'Retry the request' }));
    await waitFor(() => {
      expect(posted('/actions')).toHaveLength(2);
    });
    await announced(NOT_KNOWN);
    await sendDraft(user);
    await announced('Nothing changed. You can try it again.');
    expect(screen.queryByRole('button', { name: 'Retry the request' })).toBeNull();
    await sendDraft(user);
    await waitFor(() => {
      expect(posted('/actions')).toHaveLength(4);
    });

    const keys = actionBodies().map((body) => body.idempotencyKey);
    expect(new Set(keys.slice(0, 3)).size).toBe(1);
    expect(keys[3]).not.toBe(keys[0]);
  });

  it('is used with the keyboard alone and moves focus to the answer', async () => {
    const user = show();
    server.onAction = () => answered('pending_approval');
    const approveButton = await usable(`Approve ${REFUND_SUMMARY}`);

    approveButton.focus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(confirmApprove()).toHaveFocus();
    await user.keyboard('{Enter}');

    await announced(`Waiting for approval: ${REFUND_SUMMARY}.`);
    expect(result()).toHaveFocus();
    server.onAction = () => Promise.reject(new TypeError('Failed to fetch'));
    await sendDraft(user);
    await announced('No answer from the server');
    expect(result()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Retry the request' })).toHaveFocus();
  });

  it('lists the session’s requests with server-written text only', async () => {
    server.actions = {
      ...offers(1),
      actions: [
        record('denied', {
          summary: '<img src=x onerror=alert(1)> refund',
          denialReason: 'exceeds_refundable',
        }),
        record('rejected', {
          decisionReason: 'Customer withdrew the claim.',
          approval: {
            id: newId('approval'),
            requiredRole: 'manager',
            status: 'rejected',
            expiresAt: '2026-12-12T09:00:00.000Z',
            decidedBy: null,
            decidedAt: null,
            reason: null,
          },
        }),
      ],
    };
    show();

    const requests = await within(panel()).findByRole('list', { name: 'Requests' });
    expect(requests).toHaveTextContent('<img src=x onerror=alert(1)> refund');
    expect(requests).toHaveTextContent('Status: Denied');
    expect(requests).toHaveTextContent(
      'Reason: the amount is more than can still be refunded on this order',
    );
    expect(requests).toHaveTextContent('Rejected by the requester: Customer withdrew the claim.');
    expect(requests).toHaveTextContent('Approval by a manager: rejected');
    expect(requests.querySelector('img')).toBeNull();
    expect(within(panel()).getByRole('list', { name: 'Proposed actions' })).toHaveTextContent(
      REFUND_SUMMARY,
    );
    expect(panel()).not.toHaveTextContent(RATIONALE);
  });

  it('shows no success the server did not record, whatever the agent wrote', async () => {
    const claimed = surface(1);
    const claim = 'Refund issued and the reply was sent. Status: Done.';
    claimed.elements.claim = { id: 'claim', type: 'Text', v: 1, props: { text: claim } };
    claimed.elements.root?.children?.unshift('claim');
    show(1, claimed);

    expect(await screen.findByText(claim)).toBeInTheDocument();
    expect(await within(panel()).findByText('Nothing was requested yet.')).toBeInTheDocument();
    expect(panel()).not.toHaveTextContent(/Refund issued|reply was sent|Status: Done/);
    expect(result()).toBeEmptyDOMElement();
    expect(posted('/actions')).toEqual([]);
  });

  it('refreshes the panel when the stream reports a result', async () => {
    server.snapshot = snapshot(1, 'gathering', { surface: surface(1) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Investigation sessionId={sessionId} snapshot={server.snapshot} caseRecord={caseRecord} />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(reads().length).toBeGreaterThan(0);
    });
    const before = reads().length;
    server.actions = { ...offers(1), actions: [record('executed')] };

    act(() => {
      FakeEventSource.instances[0]?.send(2, {
        type: 'action.result',
        payload: {
          actionRecordId: newId('actionRecord'),
          elementId: 'refund',
          actionId: 'issueRefund',
          status: 'executed',
        },
      });
    });

    await waitFor(() => {
      expect(reads().length).toBe(before + 1);
    });
    expect(await within(panel()).findByText('Done')).toBeInTheDocument();
  });

  it('keeps model links behind the allowed hosts', async () => {
    show();

    expect(await screen.findByText('Track parcel')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Track parcel' })).toBeNull();
    expect(screen.getByText('(link removed)')).toBeInTheDocument();
  });
});

describe('draft editor and missing facts', () => {
  beforeEach(() => {
    sent.length = 0;
    FakeEventSource.instances = [];
    server.actions = offers(1);
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const text = await request.text();
        const path = new URL(request.url).pathname;
        const body = text === '' ? null : (JSON.parse(text) as unknown);
        sent.push({ method: request.method, path, headers: request.headers, body });
        const [status, payload] =
          request.method === 'POST' && path.endsWith('/actions')
            ? await server.onAction(body)
            : request.method === 'POST' && path.endsWith('/actions/decline')
              ? server.onDecline(body)
              : request.method === 'POST'
                ? await server.onInteraction(body)
                : path.endsWith('/actions')
                  ? [200, server.actions]
                  : [200, server.snapshot];
        return new Response(JSON.stringify(payload), {
          status,
          headers: {
            'content-type': 'application/json',
            ...(status === 429 ? { 'retry-after': '90' } : {}),
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('edits, asks the agent for a revision, then sends the revised draft', async () => {
    const user = show();
    const revised = 'We refunded the order in full, including shipping.';
    server.onInteraction = () => {
      server.snapshot = snapshot(2, 'queued', { surface: surface(1) });
      return started();
    };
    server.onAction = () => answered('pending_approval');

    const field = await screen.findByLabelText('Draft text');
    await user.clear(field);
    await user.type(field, revised);
    expectRefused(sendButton());
    await user.click(screen.getByRole('button', { name: 'Request revision' }));

    await announced('Sent to the agent. It is working on it.');
    const [revision] = posted('/interactions');
    expect(revision?.path).toBe(`/api/v1/sessions/${sessionId}/interactions`);
    expect(Interaction.parse(revision?.body)).toMatchObject({
      surfaceId: SURFACE_ID,
      rev: 1,
      elementId: 'reply',
      event: 'revise',
      route: 'agent',
      payload: { body: revised },
    });
    expect(posted('/actions')).toEqual([]);

    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(1);
    });
    server.actions = offers(2, null, revised);
    act(() => {
      FakeEventSource.instances[0]?.send(2, {
        type: 'surface.snapshot',
        payload: { rev: 2, surface: surface(2, revised) },
      });
    });
    expect(await screen.findByLabelText('Draft text')).toHaveValue(revised);
    await sendDraft(user);

    // The answer of this fake server names the refund; the result says what the person sent.
    await announced(`Waiting for approval: ${REPLY_SUMMARY}.`);
    expect(actionBodies()).toEqual([
      expect.objectContaining({ elementId: 'reply', args: { body: revised }, surfaceRev: 2 }),
    ]);
  });

  it('sends the missing facts to the agent', async () => {
    const user = show();
    server.onInteraction = started;

    await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
    await user.click(screen.getByRole('button', { name: 'Send answers' }));

    await announced('Sent to the agent.');
    const [submitted] = posted('/interactions');
    expect(Interaction.parse(submitted?.body)).toMatchObject({
      elementId: 'facts',
      event: 'submit',
      route: 'agent',
      payload: { trackingNumber: 'TRK-1' },
    });
  });

  it('says that other runs are still working, and the same answers can be sent again', async () => {
    const user = show();
    server.onInteraction = () => [
      429,
      {
        error: {
          code: 'too_many_requests',
          message: 'Refused',
          requestId: 'r',
          reason: 'other_runs_active',
        },
      },
    ];
    await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
    await user.click(screen.getByRole('button', { name: 'Send answers' }));

    await announced(
      "Not started: other agent runs are still working, and together they could reach this month's spending limit. Try again when one of them has finished.",
    );
    expect(result()).not.toHaveTextContent(/1 February|UTC|USD/);
    expect(FakeEventSource.instances).toHaveLength(0);
    expect(screen.getByLabelText('Tracking number')).toHaveValue('TRK-1');

    server.onInteraction = started;
    await user.click(await usable('Send answers'));
    await announced('Sent to the agent.');
  });

  it('names a reached monthly ceiling and when it opens, and shows nothing as sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T23:58:30.000Z'));
    try {
      const user = show();
      server.onInteraction = () =>
        refused(
          429,
          'too_many_requests',
          "Your organization has reached this month's spending limit for agent runs. Runs can start again on the first day of next month (UTC).",
        );

      await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
      await user.click(screen.getByRole('button', { name: 'Send answers' }));

      await announced(
        "Not started: your organization has reached this month's spending limit for agent runs, so no run was started. Runs can start again on 1 January 2027 at 00:00 UTC.",
      );
      expect(result()).not.toHaveTextContent(/sent to the agent/i);
      expect(screen.queryByRole('button', { name: 'Retry the request' })).toBeNull();
      expect(FakeEventSource.instances).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [
      'a changed view',
      () => {
        server.snapshot = snapshot(2, null, { surface: surface(2) });
        return refused(409, 'conflict');
      },
      'Not done: the card changed since you saw it.',
    ],
    [
      'an active run',
      () => {
        server.snapshot = snapshot(2, 'gathering', { surface: surface(1) });
        return refused(409, 'conflict');
      },
      'Not sent: the agent is still working.',
    ],
    [
      'refused values',
      () => refused(400, 'validation_failed'),
      'Not sent: the agent route did not',
    ],
    [
      'a 503 in the error body, which the agent route raises before it stores anything',
      () => refused(503, 'service_unavailable'),
      'Not sent: the server is unavailable right now. Nothing was sent. If this continues, ask an administrator.',
    ],
    [
      'a 503 because the model prices are not set',
      () => refusedBecause('prices_not_set'),
      'Not sent: runs are paused until an operator sets the model prices. Nothing was sent to the model.',
    ],
    [
      'a 503 with a reason this page does not know',
      () => refusedBecause('prices_changed'),
      'Not sent: the server is unavailable right now. Nothing was sent. If this continues, ask an administrator.',
    ],
    ['a 503 without the error body', (): Answer => [503, ''], NOT_KNOWN],
    ['a 500', () => refused(500, 'internal_error'), SERVER_ERROR],
  ] as const)('explains %s', async (_, answer, text) => {
    const user = show();
    server.onInteraction = answer;

    await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
    await user.click(screen.getByRole('button', { name: 'Send answers' }));

    await announced(text);
  });

  describe('the requester reject', () => {
    const pending = () => ({ ...offers(1), actions: [record('pending_approval')] });

    async function rejectFromCard(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Reject' }));
      return within(await screen.findByRole('dialog')).getByLabelText('Reason');
    }

    async function rejectFromPanel(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await within(panel()).findByRole('button', { name: 'Reject this request' }));
    }

    const rejectsSent = () => [...posted('/interactions'), ...posted('/actions/decline')];

    it('asks for a reason before it sends anything, with focus in the field', async () => {
      const user = show();
      server.onDecline = declined;

      const field = await rejectFromCard(user);

      expect(field).toHaveFocus();
      expect(field).toHaveAttribute('maxlength', '500');
      expect(dialog('card')).toHaveTextContent(/Refund 57\.00 EUR on order HG-1002/);
      expect(rejectsSent()).toEqual([]);
    });

    it('sends nothing without a reason, and a blank one counts as none', async () => {
      const user = show();
      server.onDecline = declined;
      const field = await rejectFromCard(user);

      await user.type(field, '   ');
      await user.click(confirmReject('card'));

      expect(
        within(dialog('card')).getByText('Enter a reason before you reject.'),
      ).toBeInTheDocument();
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(rejectsSent()).toEqual([]);
    });

    it('sends the trimmed reason with the card and moves focus to the answer', async () => {
      const user = show();
      server.onDecline = declined;
      await rejectFromCard(user);

      await giveReason(user, '  The customer withdrew the claim.  ', 'card');

      await announced(DECLINED);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(rejectsSent()).toHaveLength(1);
      const [request] = posted('/actions/decline');
      expect(request?.path).toBe(`/api/v1/sessions/${sessionId}/actions/decline`);
      expect(Interaction.parse(request?.body)).toMatchObject({
        surfaceId: SURFACE_ID,
        rev: 1,
        elementId: 'refund',
        event: 'reject',
        route: 'agent',
        payload: { actionId: REFUND.actionId, reason: 'The customer withdrew the claim.' },
      });
      await waitFor(() => {
        expect(result()).toHaveFocus();
      });
    });

    it('cancels with Escape, sends nothing and resets the card', async () => {
      const user = show();
      server.onDecline = declined;
      await rejectFromCard(user);

      await user.keyboard('{Escape}');

      await announced('Rejection cancelled. Nothing was sent.');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(rejectsSent()).toEqual([]);
      await waitFor(() => {
        expect(result()).toHaveFocus();
      });
      expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
    });

    it.each([
      [
        '409 while a run is active',
        () => {
          server.snapshot = snapshot(2, 'gathering', { surface: surface(1) });
          return refused(409, 'conflict');
        },
        'Not saved: the agent is still working, so the rejection was not recorded.',
      ],
      [
        '409 with nothing pending',
        () => {
          server.snapshot = snapshot(2, null, { surface: surface(1) });
          return refused(409, 'conflict');
        },
        'Not sent: nothing is pending for this card, or the case is closed.',
      ],
      [
        '403',
        () => refused(403, 'forbidden'),
        'Not done: only the person who requested it can reject this request here.',
      ],
      ['404', () => refused(404, 'not_found'), 'Not done: this proposal no longer exists.'],
      ['200 for a repeat', (): Answer => [200, started()[1]], REJECTED],
    ] as const)('says what %s means', async (_, answer, text) => {
      server.actions = pending();
      const user = show();
      server.onInteraction = answer;
      await rejectFromPanel(user);

      await giveReason(user, 'Not needed');

      await announced(text);
      expect(posted('/interactions')).toHaveLength(1);
      expect(posted('/actions')).toEqual([]);
    });

    it('rejects a waiting request from the actions panel', async () => {
      server.actions = pending();
      const user = show();
      server.onInteraction = started;

      await user.click(await within(panel()).findByRole('button', { name: 'Reject this request' }));
      await giveReason(user, 'Duplicate of an earlier refund');

      await announced(REJECTED);
      expect(Interaction.parse(posted('/interactions')[0]?.body)).toMatchObject({
        surfaceId: SURFACE_ID,
        rev: 1,
        elementId: 'refund',
        event: 'reject',
        route: 'agent',
        payload: { actionId: REFUND.actionId, reason: 'Duplicate of an earlier refund' },
      });
    });

    it('says on the button of the request that it is being rejected, and keeps the focus there', async () => {
      server.actions = pending();
      const user = show();
      let answer: (value: Answer) => void = () => undefined;
      server.onInteraction = () =>
        new Promise((resolve) => {
          answer = resolve;
        });
      await rejectFromPanel(user);

      await giveReason(user, 'Duplicate of an earlier refund');

      const button = await within(panel()).findByRole('button', { name: 'Rejecting…' });
      expect(button).toHaveAttribute('aria-busy', 'true');
      await waitFor(() => {
        expect(button).toHaveFocus();
      });
      expect(result()).toBeEmptyDOMElement();
      await user.click(button);
      expect(screen.queryByRole('dialog')).toBeNull();
      answer(started());
      await announced(REJECTED);
      expect(rejectsSent()).toHaveLength(1);
    });

    const replanned = (rev: number, amountMinor: number): Surface => {
      const view = surface(rev);
      const action = { ...REFUND, args: { ...REFUND.args, amountMinor } };
      if (view.elements.refund) view.elements.refund.props.action = action;
      return view;
    };

    it.each(['card', 'panel'] as const)(
      'sends nothing when the offer changed while the dialog from the %s was open',
      async (source) => {
        server.actions = pending();
        const view = surface(1);
        const user = show(1, view);
        server.snapshot = snapshot(1, 'gathering', { surface: view });
        server.onInteraction = started;
        await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
        await user.click(screen.getByRole('button', { name: 'Send answers' }));
        await waitFor(() => {
          expect(FakeEventSource.instances).toHaveLength(1);
        });
        await announced('Sent to the agent.');
        const before = posted('/interactions').length;
        const opener =
          source === 'card'
            ? screen.getByRole('button', { name: 'Reject' })
            : await within(panel()).findByRole('button', { name: 'Reject this request' });
        await user.click(opener);
        expect(dialog(source)).toHaveTextContent(/Refund 57\.00 EUR on order HG-1002/);

        act(() => {
          FakeEventSource.instances[0]?.send(2, {
            type: 'surface.snapshot',
            payload: { rev: 2, surface: replanned(2, 4200) },
          });
        });
        await giveReason(user, 'Too much', source);

        if (source === 'card') {
          expect(within(dialog('card')).getByRole('alert')).toHaveTextContent(
            'The card changed while you were writing. Your reason was not saved. You can copy it from here.',
          );
          expect(within(dialog('card')).getByLabelText('Reason')).toHaveValue('Too much');
          expect(rejectsSent()).toHaveLength(before);
          return;
        }
        await announced('Not done: the card changed since you saw it.');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(posted('/interactions')).toHaveLength(before);
        await waitFor(() => {
          expect(result()).toHaveFocus();
        });
      },
    );

    it('does not open the dialog for a request whose card now offers something else', async () => {
      server.actions = pending();
      const user = show(2, replanned(2, 4200));

      await user.click(await within(panel()).findByRole('button', { name: 'Reject this request' }));

      await announced('Not done: the card changed since you saw it.');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(posted('/interactions')).toEqual([]);
    });

    it('is used from the panel with the keyboard alone, and Escape returns to its button', async () => {
      server.actions = pending();
      const user = show();
      server.onInteraction = started;
      const button = await within(panel()).findByRole('button', { name: 'Reject this request' });
      button.focus();

      await user.keyboard('{Enter}');
      expect(within(dialog()).getByLabelText('Reason')).toHaveFocus();
      await user.keyboard('{Escape}');

      await waitFor(() => {
        expect(button).toHaveFocus();
      });
      expect(posted('/interactions')).toEqual([]);

      await user.keyboard('{Enter}');
      await user.keyboard('Customer called back');
      await user.tab();
      expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toHaveFocus();
      await user.tab();
      expect(within(dialog()).getByRole('button', { name: 'Reject request' })).toHaveFocus();
      await user.keyboard('{Enter}');

      await announced(REJECTED);
      await waitFor(() => {
        expect(result()).toHaveFocus();
      });
      expect(Interaction.parse(posted('/interactions')[0]?.body).payload).toEqual({
        actionId: REFUND.actionId,
        reason: 'Customer called back',
      });
    });

    const DONE = `Already done on 11 Dec 2026, 09:00 UTC: ${REFUND_SUMMARY}. It cannot be requested again.`;

    it.each<[string, () => SessionActionsResponse, string]>([
      ['done', requested('executed'), `Not sent. ${DONE}`],
      [
        'waiting',
        requested('pending_approval'),
        `Not sent. Already requested: ${REFUND_SUMMARY}. It is waiting for approval. To reject it, use “Reject this request” under Requests.`,
      ],
      [
        'running',
        requested('executing'),
        `Not sent. Already approved: ${REFUND_SUMMARY}. It is being carried out.`,
      ],
      [
        'requested with a status not known',
        refusedFor('already_requested'),
        `Not sent. Already requested: ${REFUND_SUMMARY}.`,
      ],
    ])(
      'asks for no reason and sends nothing for a Reject just before the card is found %s',
      async (_, answer, text) => {
        const client = mount();
        await usable(`Approve ${REFUND_SUMMARY}`);
        const reject = within(refundCard()).getByRole('button', { name: 'Reject' });
        server.actions = answer();

        act(() => {
          client.setQueryData(sessionActionsQuery(sessionId).queryKey, answer());
          reject.click();
        });

        await waitFor(() => {
          expect(result()).toHaveTextContent(text);
        });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(posted('/interactions')).toEqual([]);
        await expectNoButtons();
      },
    );

    it('moves the focus to the reason when the card loses its buttons', async () => {
      const client = mount();
      await usable(`Approve ${REFUND_SUMMARY}`);
      within(refundCard()).getByRole('button', { name: 'Reject' }).focus();

      server.actions = refusedFor('case_closed')();
      await act(() => client.invalidateQueries());

      await expectNoButtons();
      expect(document.activeElement?.textContent).toBe('Not available: the case is closed.');
    });

    it('leaves a waiting request to be rejected in the Record pane only', async () => {
      server.actions = requested('pending_approval')();
      const user = show();
      server.onInteraction = started;
      await expectNoButtons();

      const [reject] = await within(panel()).findAllByRole('button', {
        name: 'Reject this request',
      });
      await user.click(reject ?? document.body);
      await giveReason(user, 'Duplicate of an earlier refund');

      await announced(REJECTED);
      expect(posted('/interactions')).toHaveLength(1);
    });

    it.each([
      ['panel', 'This request was approved, and the server ran it.'],
      ['card', DONE],
    ] as const)(
      'keeps the typed reason when the request settles while the dialog from the %s is open',
      async (source, words) => {
        server.actions = pending();
        const [waiting] = server.actions.actions;
        if (!waiting) throw new Error('No request');
        const client = mount();
        const user = userEvent.setup();
        await user.click(
          source === 'card'
            ? await screen.findByRole('button', { name: 'Reject' })
            : await within(panel()).findByRole('button', { name: 'Reject this request' }),
        );
        const field = within(dialog(source)).getByLabelText('Reason');
        await user.type(field, 'Wrong order');

        server.actions = {
          ...offers(1, 'already_requested'),
          actions: [{ ...waiting, status: 'executed', executedAt: '2026-12-11T09:00:01.000Z' }],
        };
        await act(() => client.invalidateQueries());

        expect(await within(dialog(source)).findByRole('alert')).toHaveTextContent(
          `${words} Your reason was not saved. You can copy it from here.`,
        );
        expect(field).toHaveValue('Wrong order');
        expect(field).toHaveAttribute('readonly');
        expect(within(dialog(source)).queryByRole('button', { name: /^Reject/ })).toBeNull();
        await user.click(within(dialog(source)).getByRole('button', { name: 'Close' }));

        await waitFor(() => {
          expect(result()).toHaveFocus();
        });
        expect(rejectsSent()).toEqual([]);
      },
    );

    it('leaves a reason the server did not take on the page, until the next command', async () => {
      server.actions = pending();
      const user = show();
      server.snapshot = snapshot(2, null, { surface: surface(1) });
      server.onInteraction = () => refused(409, 'conflict');
      await rejectFromPanel(user);
      await giveReason(user, 'Wrong order');
      await announced('Not sent: nothing is pending for this card, or the case is closed.');

      const kept = () =>
        screen.queryByLabelText('The reason you typed was not saved. You can copy it.');
      expect(kept()).toHaveValue('Wrong order');
      expect(kept()).toHaveAttribute('readonly');

      server.onInteraction = started;
      await rejectFromPanel(user);
      await giveReason(user, 'Wrong order again');
      await announced(REJECTED);
      expect(kept()).toBeNull();
    });

    it('offers no panel reject for a request that is not waiting', async () => {
      server.actions = { ...offers(1), actions: [record('executed'), record('rejected')] };
      show();

      expect(await within(panel()).findAllByRole('listitem')).not.toHaveLength(0);
      expect(
        within(panel()).queryByRole('button', { name: 'Reject this request' }),
      ).not.toBeInTheDocument();
    });
  });
});

describe('ActionsPanel polling', () => {
  beforeEach(() => {
    sent.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        sent.push({
          method: request.method,
          path: new URL(request.url).pathname,
          headers: request.headers,
          body: null,
        });
        return Promise.resolve(
          new Response(JSON.stringify(server.actions), {
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function readsAfter(intervals: number) {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ActionsPanel
          sessionId={sessionId}
          surface={null}
          answered={new Set()}
          rejectedRequest={null}
          onReject={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(reads()).toHaveLength(1);
    });
    for (let index = 0; index < intervals; index++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      });
    }
    return reads().length;
  }

  it.each(['pending_approval', 'executing'] as const)(
    'reads again every 5 seconds while a request is %s',
    async (status) => {
      server.actions = { ...offers(1), actions: [record('executed'), record(status)] };

      await expect(readsAfter(2)).resolves.toBe(3);
    },
  );

  it('does not poll once every request has settled', async () => {
    server.actions = {
      ...offers(1, 'already_requested'),
      actions: [record('executed'), record('denied'), record('failed')],
    };

    await expect(readsAfter(6)).resolves.toBe(1);
  });

  it('reads again every 15 seconds while a proposal can still be decided by another person', async () => {
    server.actions = offers(1);

    await expect(readsAfter(6)).resolves.toBe(3);
  });
});
