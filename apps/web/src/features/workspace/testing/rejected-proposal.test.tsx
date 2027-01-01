import {
  newId,
  type ActionRecord,
  type Interaction,
  type SessionActionsResponse,
  type SessionSnapshot,
  type Surface,
} from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Investigation } from '../components/investigation';
import { FakeEventSource, caseRecord, runId, sessionId, snapshot } from './fake-event-source';
import { breakReadingOf418, unhandledDuring } from './unexpected-errors';

const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 5700, currency: 'EUR' },
} as const;
const REPLY = { actionId: 'sendReply', args: { body: 'We refunded the order.' } } as const;
const REFUND_SUMMARY = 'Refund 57.00 EUR on order HG-1002';
const REASON = 'The photos show an older crack.';
const DECIDED_AT = '2026-12-11T09:05:00.000Z';
const NEXT_RUN = 'The agent is told about this when you start the next run.';
const NOT_SAVED = 'Your reason was not saved. You can copy it from here.';
const UNEXPECTED =
  'Something went wrong, so the result is not known. Check the case before you try again.';

const declinedText = (reason = REASON) =>
  `Proposal rejected by Tess Tier on 11 December 2026, 09:05 UTC: ${REFUND_SUMMARY}. Reason: ${reason}`;

const rejected = (patch: Partial<ActionRecord> = {}): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...REFUND,
  status: 'rejected',
  summary: REFUND_SUMMARY,
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: DECIDED_AT,
  executedAt: null,
  denialReason: null,
  decisionReason: REASON,
  approval: null,
  ...patch,
});

function view(rev: number, text: string | null): Surface {
  return {
    schemaVersion: 1,
    catalogVersion: '2026.12',
    surfaceId: 'case-view',
    rev,
    root: 'root',
    elements: {
      root: { id: 'root', type: 'Stack', v: 1, props: {}, children: ['refund', 'reply', 'words'] },
      refund:
        text === null
          ? {
              id: 'refund',
              type: 'ApprovalCard',
              v: 1,
              props: { title: 'Refund the order', rationale: 'It broke.', action: REFUND },
            }
          : { id: 'refund', type: 'Text', v: 1, props: { text } },
      reply: {
        id: 'reply',
        type: 'DraftEditor',
        v: 1,
        props: { title: 'Reply', channel: 'email', action: REPLY },
      },
      words: { id: 'words', type: 'Text', v: 1, props: { text: 'The lamp arrived broken.' } },
    },
    state: {},
  };
}

const replyOffer = {
  elementId: 'reply',
  actionId: REPLY.actionId,
  args: { ...REPLY.args },
  summary: 'Send this email reply to the customer',
  requiredRole: null,
  blocked: null,
};

const proposed = (): SessionActionsResponse => ({
  surfaceRev: 1,
  offers: [
    { elementId: 'refund', ...REFUND, summary: REFUND_SUMMARY, requiredRole: null, blocked: null },
    replyOffer,
  ],
  actions: [],
});

type Answer = readonly [number, unknown];

const refused = (status: number, code: string): Answer => [
  status,
  { error: { code, message: 'Refused', requestId: 'r' } },
];

const server: {
  snapshot: SessionSnapshot;
  actions: SessionActionsResponse;
  sent: { readonly path: string; readonly body: unknown }[];
  onDecline: (body: Interaction) => Answer | Promise<Answer>;
} = {
  snapshot: snapshot(0),
  actions: proposed(),
  sent: [],
  onDecline: () => refused(500, 'internal'),
};

const ended = (startedAt: string): Partial<SessionSnapshot> => ({
  run: {
    id: runId,
    sessionId,
    status: 'awaiting_user',
    phase: null,
    errorCode: null,
    startedAt,
    finishedAt: startedAt,
  },
});

/** What the server holds once it has stored the rejection. */
function store(record: ActionRecord = rejected(), text = declinedText()) {
  server.snapshot = { ...server.snapshot, seq: 2, surface: view(2, text) };
  server.actions = { surfaceRev: 2, offers: [replyOffer], actions: [record] };
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Investigation sessionId={sessionId} snapshot={server.snapshot} caseRecord={caseRecord} />
    </QueryClientProvider>,
  );
  return client;
}

const decided = () => screen.findByRole('group', { name: 'Decided by a person' });
const dialog = () => screen.getByRole('dialog', { name: 'Reject this proposal?' });
const confirm = () => within(dialog()).getByRole('button', { name: 'Reject proposal' });
const field = () => within(dialog()).getByLabelText('Reason');
const result = () => screen.getByRole('status', { name: 'Action result' });
const declines = () => server.sent.filter(({ path }) => path.endsWith('/actions/decline'));
const runsStarted = () => server.sent.filter(({ path }) => /\/(messages|interactions)$/.test(path));

/** The page follows the log after a rejection, its own or another person's; the card comes there. */
async function cardReplaced() {
  await waitFor(() => {
    expect(FakeEventSource.instances).toHaveLength(1);
  });
  const element = view(2, declinedText()).elements['refund'];
  if (!element) throw new Error('No element');
  act(() => {
    FakeEventSource.instances[0]?.open();
    FakeEventSource.instances[0]?.send(2, {
      type: 'surface.patch',
      payload: {
        rev: 2,
        patch: { surfaceId: 'case-view', baseRev: 1, ops: [{ op: 'upsert', element }] },
      },
    });
  });
  return decided();
}

async function typeReason(user: ReturnType<typeof userEvent.setup>, reason = REASON) {
  await user.click(await screen.findByRole('button', { name: 'Reject' }));
  await user.type(field(), reason);
}

beforeEach(() => {
  server.snapshot = snapshot(1, null, { surface: view(1, null) });
  server.actions = proposed();
  server.sent = [];
  server.onDecline = () => {
    store();
    return [200, { action: rejected() }];
  };
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname: path } = new URL(request.url);
      let answer: Answer;
      if (request.method === 'POST') {
        const body = (await request.json()) as Interaction;
        server.sent.push({ path, body });
        answer = path.endsWith('/actions/decline')
          ? await server.onDecline(body)
          : refused(500, 'internal');
      } else answer = [200, path.endsWith('/actions') ? server.actions : server.snapshot];
      return new Response(JSON.stringify(answer[1]), {
        status: answer[0],
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a rejected proposal in the case view', () => {
  it('shows who rejected it, when and why, in the margin of a person', async () => {
    store();
    mount();

    const card = await decided();
    expect(card).toHaveTextContent(REFUND_SUMMARY);
    expect(card).toHaveTextContent(
      'Rejected by Tess Tier, 11 Dec 2026, 09:05 UTC. Nothing was requested and nothing ran.',
    );
    expect(within(card).getByText(REASON)).toBeInTheDocument();
    expect(card).not.toHaveTextContent('Proposal rejected by');
    expect(within(card).queryAllByRole('button')).toEqual([]);
  });

  it('shows the reason as plain text', async () => {
    const reason = '<img src=x onerror="alert(1)"> **not bold**';
    store(rejected({ decisionReason: reason }), declinedText(reason));
    mount();

    const card = await decided();
    expect(within(card).getByText(reason)).toBeInTheDocument();
    expect(card.querySelector('img, b')).toBeNull();
  });

  it('never shows a text of that form as the agent’s, or as a decision, without a record', async () => {
    store(rejected({ decisionReason: 'Another reason' }));
    mount();

    expect(
      await screen.findByText('A decision belongs here, but the record of it could not be read.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(declinedText())).toBeNull();
    expect(screen.queryByRole('group', { name: 'Decided by a person' })).toBeNull();
    expect(screen.getByText('The lamp arrived broken.')).toBeInTheDocument();
  });

  it.each<[string, Partial<SessionSnapshot>, boolean]>([
    ['no run started after it', ended('2026-12-11T09:00:00.000Z'), true],
    ['a run started after it', ended('2026-12-11T09:06:00.000Z'), false],
    ['there never was a run', {}, true],
  ])('says that the agent is told only if it is true: %s', async (_, patch, said) => {
    server.snapshot = { ...server.snapshot, ...patch };
    store();
    mount();

    const card = await decided();
    expect(within(card).queryAllByText(NEXT_RUN)).toHaveLength(said ? 1 : 0);
  });

  it('does not say so of a rejection that a run is no longer given', async () => {
    store();
    const newer = Array.from({ length: 5 }, (_, index) =>
      rejected({ elementId: `old-${String(index)}`, createdAt: '2026-12-11T09:30:00.000Z' }),
    );
    server.actions = { ...server.actions, actions: [...newer, ...server.actions.actions] };
    mount();

    expect(within(await decided()).queryByText(NEXT_RUN)).toBeNull();
  });

  it('is listed in the Record pane apart from the requests', async () => {
    store();
    mount();

    const list = await screen.findByRole('list', { name: 'Rejected proposals' });
    expect(list).toHaveTextContent('Proposal rejected by Tess Tier, 11 Dec 2026, 09:05 UTC');
    expect(list).toHaveTextContent(`Reason: ${REASON}`);
    const record = screen.getByRole('region', { name: 'Record' });
    expect(record).toHaveTextContent('Nothing was requested yet.');
    expect(record).not.toHaveTextContent('Requested by');
  });
});

describe('rejecting a proposal', () => {
  it('stores it, replaces the card and starts no run', async () => {
    const user = userEvent.setup();
    mount();
    await typeReason(user);
    await user.click(confirm());

    const card = await cardReplaced();
    await waitFor(() => {
      expect(card).toHaveTextContent(NEXT_RUN);
    });
    expect(screen.queryByRole('region', { name: 'Refund the order' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Reply' })).toBeInTheDocument();
    expect(result()).toHaveTextContent(
      `Proposal rejected: ${REFUND_SUMMARY}. Your reason is stored. Nothing ran, and no run was started.`,
    );
    expect(runsStarted()).toEqual([]);
  });

  it('keeps a reply that someone is editing', async () => {
    const user = userEvent.setup();
    mount();
    const draft = await screen.findByLabelText<HTMLTextAreaElement>('Draft text');
    await user.type(draft, ' Sorry.');
    draft.setSelectionRange(3, 5);
    await typeReason(user);
    await user.click(confirm());

    await cardReplaced();
    expect(screen.getByLabelText('Draft text')).toBe(draft);
    expect(draft).toHaveValue('We refunded the order. Sorry.');
    expect([draft.selectionStart, draft.selectionEnd]).toEqual([3, 5]);
  });

  it('sends one request for a double click, and stays open until the answer', async () => {
    const user = userEvent.setup();
    let answer: (value: Answer) => void = () => undefined;
    server.onDecline = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    mount();
    await typeReason(user);
    await user.dblClick(confirm());

    const pending = within(dialog()).getByRole('button', { name: 'Rejecting…' });
    expect(pending).toHaveAttribute('aria-disabled', 'true');
    expect(pending).toHaveFocus();
    expect(field()).toHaveAttribute('readonly');
    await user.keyboard('{Escape}');
    expect(field()).toHaveValue(REASON);

    store();
    await act(async () => {
      answer([200, { action: rejected() }]);
      await Promise.resolve();
    });
    await cardReplaced();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(declines()).toHaveLength(1);
  });

  it.each<[string, () => Answer, string]>([
    [
      'an older API that does not know the route',
      () => refused(404, 'not_found'),
      `The server did not find this proposal, or it cannot store a rejection yet. Reload the page to see the case as it is now. ${NOT_SAVED}`,
    ],
    [
      'a signed-out person',
      () => refused(401, 'unauthenticated'),
      `Not done: you are signed out. ${NOT_SAVED}`,
    ],
    [
      'a refused payload',
      () => refused(400, 'validation_failed'),
      `The server did not accept this rejection. ${NOT_SAVED}`,
    ],
    [
      'an old revision',
      () => {
        server.actions = { ...proposed(), surfaceRev: 2 };
        return refused(409, 'conflict');
      },
      `The card changed while you were writing. ${NOT_SAVED}`,
    ],
    [
      'an approval that was first',
      () => {
        const [offer] = proposed().offers;
        if (offer) {
          server.actions = {
            ...proposed(),
            offers: [{ ...offer, blocked: 'already_requested' }, replyOffer],
          };
        }
        return refused(409, 'conflict');
      },
      `Already requested: ${REFUND_SUMMARY}. ${NOT_SAVED}`,
    ],
  ])('keeps the reason to copy after %s', async (_, answer, words) => {
    const user = userEvent.setup();
    server.onDecline = answer;
    mount();
    await typeReason(user);
    await user.click(confirm());

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(words);
    expect(field()).toHaveValue(REASON);
    expect(within(dialog()).queryByRole('button', { name: 'Reject proposal' })).toBeNull();

    await user.click(within(dialog()).getByRole('button', { name: 'Close' }));
    expect(result()).toHaveTextContent('Not rejected: the server did not store the rejection.');
  });

  it('sends the same request again after a card that could not be replaced', async () => {
    const user = userEvent.setup();
    const stored = server.onDecline;
    server.onDecline = () => refused(409, 'conflict');
    mount();
    await typeReason(user);
    await user.click(confirm());

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      'The server did not store the rejection. Try again.',
    );
    expect(field()).toHaveValue(REASON);
    server.onDecline = stored;
    await user.click(confirm());

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const [first, second] = declines();
    expect(second?.body).toEqual(first?.body);
  });

  it('counts a rejection whose answer was lost as stored', async () => {
    const user = userEvent.setup();
    server.onDecline = () => {
      store();
      return refused(502, 'bad_gateway');
    };
    mount();
    await typeReason(user);
    await user.click(confirm());

    await cardReplaced();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(result()).toHaveTextContent(`Proposal rejected: ${REFUND_SUMMARY}.`);
  });

  it('does not call a rejection failed when nobody knows', async () => {
    const user = userEvent.setup();
    server.onDecline = () => refused(500, 'internal');
    mount();
    await typeReason(user);
    await user.click(confirm());

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      'it is not known whether the rejection was stored',
    );
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(result()).toHaveTextContent('the result is not known');
    expect(result()).not.toHaveTextContent('Something went wrong');
    expect(result()).not.toHaveTextContent('Not rejected');
  });

  it('says in the dialog after an unexpected error that the result is not known', async () => {
    const broken = new Error('Internal detail');
    const repair = breakReadingOf418(broken);
    try {
      const user = userEvent.setup();
      const stored = server.onDecline;
      server.onDecline = () => refused(418, 'bad_request');
      mount();
      await typeReason(user);

      const errors = await unhandledDuring(async () => {
        await user.click(confirm());
        expect(await within(dialog()).findByRole('alert')).toHaveTextContent(UNEXPECTED);
      });

      expect(errors).toEqual([broken]);
      expect(document.body).not.toHaveTextContent(broken.message);
      expect(field()).toHaveValue(REASON);
      server.onDecline = stored;
      await user.click(confirm());
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      const [first, second] = declines();
      expect(second?.body).toEqual(first?.body);
    } finally {
      repair();
    }
  });

  it('says the same when that dialog is closed without another try', async () => {
    const broken = new Error('Internal detail');
    const repair = breakReadingOf418(broken);
    try {
      const user = userEvent.setup();
      server.onDecline = () => refused(418, 'bad_request');
      mount();
      await typeReason(user);
      const errors = await unhandledDuring(async () => {
        await user.click(confirm());
        await within(dialog()).findByRole('alert');
      });
      expect(errors).toEqual([broken]);

      await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

      expect(result()).toHaveTextContent(UNEXPECTED);
      expect(declines()).toHaveLength(1);
    } finally {
      repair();
    }
  });
});

describe('a rejection whose answer is slow', () => {
  const SLOW = 'This is taking longer than usual.';
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const cancel = () => within(dialog()).getByRole('button', { name: 'Cancel' });
  const close = () => within(dialog()).getByRole('button', { name: 'Close' });

  async function sendAndWait() {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    const late = Promise.withResolvers<Answer>();
    server.onDecline = () => late.promise;
    mount();
    await typeReason(user);
    await user.click(confirm());
    return { user, answer: late.resolve };
  }

  it('cannot be closed at first, and says so on Cancel', async () => {
    const { user } = await sendAndWait();

    expect(within(dialog()).getByRole('status')).toHaveTextContent(/^Rejecting…$/);
    expect(cancel()).toHaveAttribute('aria-disabled', 'true');
    await user.click(cancel());

    expect(dialog()).not.toHaveTextContent(SLOW);
    expect(field()).toHaveValue(REASON);
  });

  it('says Close instead of Cancel only while it can be closed and still runs', async () => {
    const { user, answer } = await sendAndWait();
    const button = cancel();
    await user.click(button);
    expect(button).toHaveFocus();
    await pass(9000);
    expect(button).toHaveAccessibleName('Cancel');
    await pass(1000);

    expect(button).toHaveAccessibleName('Close');
    expect(button).toHaveFocus();
    expect(within(dialog()).getByRole('status')).toHaveTextContent(
      /^This is taking longer than usual\.$/,
    );
    expect(button.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();

    answer(refused(500, 'internal'));
    await within(dialog()).findByRole('alert');
    expect(button).toHaveAccessibleName('Cancel');
    expect(button).toHaveFocus();
  });

  it('can be closed after 10 seconds, sends nothing more, and still says that it was stored', async () => {
    const { user, answer } = await sendAndWait();
    await pass(10_000);
    expect(within(dialog()).getByRole('status')).toHaveTextContent(SLOW);

    await user.click(close());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(result()).toBeEmptyDOMElement();
    const running = screen.getByRole('status', { name: 'Action in progress' });
    expect(running).toHaveTextContent(
      `In progress: rejecting the proposal “${REFUND_SUMMARY}”. The result is not known yet.`,
    );
    await pass(100);
    expect(running).toHaveFocus();
    store();
    answer([200, { action: rejected() }]);
    await waitFor(() => {
      expect(result()).toHaveTextContent(`Proposal rejected: ${REFUND_SUMMARY}.`);
    });
    expect(running).toBeEmptyDOMElement();
    expect(result()).toHaveFocus();
    expect(declines()).toHaveLength(1);
  });

  it.each<[string, Answer, string, string]>([
    [
      'was refused',
      refused(400, 'validation_failed'),
      'Error: Not rejected: the server did not store the rejection.',
      'The reason you typed was not saved. You can copy it.',
    ],
    [
      'is not known',
      refused(500, 'internal'),
      'Warning: Result not known.',
      'It is not known whether your reason was saved. You can copy it.',
    ],
  ])(
    'says on the page that a rejection that was closed %s, and keeps its reason',
    async (...row) => {
      const [, late, words, label] = row;
      const { user, answer } = await sendAndWait();
      await pass(10_000);
      await user.click(close());

      answer(late);

      await waitFor(() => {
        expect(result()).toHaveTextContent(words);
      });
      expect(screen.getByRole('status', { name: 'Action in progress' })).toBeEmptyDOMElement();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByLabelText(label)).toHaveValue(REASON);
    },
  );
});

describe('a rejection by another person', () => {
  it('appears without a reload, and ends a reason that is being typed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    mount();
    await typeReason(user, 'Mine');

    store();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      `Tess Tier already rejected this proposal. ${NOT_SAVED}`,
    );
    expect(field()).toHaveValue('Mine');
    await user.click(within(dialog()).getByRole('button', { name: 'Close' }));
    expect(await cardReplaced()).toHaveTextContent('Rejected by Tess Tier');
    expect(declines()).toEqual([]);
  });
});
