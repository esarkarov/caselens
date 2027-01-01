import {
  ActionRequest,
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

import { Investigation } from '../components/investigation';
import {
  FakeEventSource,
  caseRecord,
  sessionId,
  snapshot,
  type SnapshotRunStatus,
} from './fake-event-source';

const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 5700, currency: 'EUR' },
} as const;
const REPLY = { actionId: 'sendReply', args: { body: 'We refunded the order.' } } as const;
const ESCALATE = { actionId: 'escalateCase', args: { reason: 'Locked account.' } } as const;
const NOTE = { actionId: 'addNote', args: { body: 'Parcel was late.' } } as const;
const REFUND_SUMMARY = 'Refund 57.00 EUR on order HG-1002';
const NOTE_SUMMARY = 'Add this note to the case';
const REPLY_SUMMARY = 'Send this email reply to the customer';
const RATIONALE = 'The parcel arrived nine days late.';

const ELEMENTS: Surface['elements'] = {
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
    props: { title: 'Reply', channel: 'email', action: REPLY },
  },
  warning: {
    id: 'warning',
    type: 'Text',
    v: 1,
    props: { text: 'The promised date was a holiday.', tone: 'warning' },
  },
  words: { id: 'words', type: 'Text', v: 1, props: { text: 'Warning: only words.' } },
  escalate: {
    id: 'escalate',
    type: 'ApprovalCard',
    v: 1,
    props: { title: 'Escalate the case', rationale: 'The account is locked.', action: ESCALATE },
  },
  second: {
    id: 'second',
    type: 'DraftEditor',
    v: 1,
    props: { title: 'Second reply', channel: 'email', action: REPLY },
  },
  facts: {
    id: 'facts',
    type: 'Form',
    v: 1,
    props: {
      title: 'Missing facts',
      statePath: '/facts',
      fields: [{ kind: 'text', name: 'tracking', label: 'Tracking number' }],
      submitLabel: 'Send answers',
    },
  },
  note: {
    id: 'note',
    type: 'DraftEditor',
    v: 1,
    props: { title: 'Note', channel: 'note', action: NOTE },
  },
};

function view(children: readonly string[], rev = 1): Surface {
  return {
    schemaVersion: 1,
    catalogVersion: '2026.12',
    surfaceId: 'case-view',
    rev,
    root: 'root',
    elements: {
      root: { id: 'root', type: 'Stack', v: 1, props: {}, children: [...children] },
      ...Object.fromEntries(
        Object.entries(ELEMENTS).filter(([elementId]) => children.includes(elementId)),
      ),
    },
    state: {},
  };
}

type Offer = SessionActionsResponse['offers'][number];

const refundOffer: Offer = {
  elementId: 'refund',
  ...REFUND,
  summary: REFUND_SUMMARY,
  requiredRole: null,
  blocked: null,
};
const replyOffer: Offer = {
  elementId: 'reply',
  ...REPLY,
  args: { ...REPLY.args },
  summary: REPLY_SUMMARY,
  requiredRole: null,
  blocked: null,
};
const noteOffer: Offer = {
  elementId: 'note',
  ...NOTE,
  args: { ...NOTE.args },
  summary: NOTE_SUMMARY,
  requiredRole: null,
  blocked: null,
};

const record = (status: ActionStatus, summary: string | null = REFUND_SUMMARY): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...REFUND,
  status,
  summary,
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: '2026-12-11T09:00:00.000Z',
  executedAt: null,
  denialReason: status === 'denied' ? 'exceeds_every_limit' : null,
  decisionReason: null,
  approval: null,
});

const server: {
  snapshot: SessionSnapshot;
  actions: SessionActionsResponse;
  answer: ActionRecord;
  /** A request arrives, and its answer gets lost. */
  lost: boolean;
  /** Every answer to a request waits for this. */
  held: Promise<void> | null;
  posted: { readonly path: string; readonly body: unknown }[];
} = {
  snapshot: snapshot(0),
  actions: { surfaceRev: null, offers: [], actions: [] },
  answer: record('executed'),
  lost: false,
  held: null,
  posted: [],
};

const started = () => ({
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
});

interface Shown {
  readonly actions?: ActionRecord[];
  readonly run?: SnapshotRunStatus;
}

function show(
  children: readonly string[],
  offers: Offer[] = [refundOffer, replyOffer],
  { actions = [], run }: Shown = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.snapshot = snapshot(1, run ?? null, { surface: view(children) });
  server.actions = { surfaceRev: 1, offers, actions };
  render(
    <QueryClientProvider client={client}>
      <Investigation sessionId={sessionId} snapshot={server.snapshot} caseRecord={caseRecord} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const line = () => screen.queryByTestId('reading-line');
const result = () => screen.getByRole('status', { name: 'Action result' });
const approveButton = () => screen.findByRole('button', { name: `Approve ${REFUND_SUMMARY}` });
const dialog = () => screen.getByRole('dialog', { name: `${REFUND_SUMMARY}?` });
const passage = (id: string) => document.getElementById(`passage-${id}`);

async function readingLine(text: string) {
  await waitFor(() => {
    expect(line()).toHaveTextContent(text);
  });
  return line() ?? document.body;
}

beforeEach(() => {
  server.posted = [];
  server.answer = record('executed');
  server.lost = false;
  server.held = null;
  FakeEventSource.instances = [];
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      let body: unknown = path.endsWith('/actions') ? server.actions : server.snapshot;
      if (request.method === 'POST') {
        const text = await request.text();
        server.posted.push({ path, body: text === '' ? null : (JSON.parse(text) as unknown) });
        await server.held;
        if (server.lost) throw new TypeError('Failed to fetch');
        body = path.endsWith('/actions')
          ? { action: server.answer }
          : path.endsWith('/actions/decline')
            ? { action: record('rejected') }
            : started();
      }
      return new Response(JSON.stringify(body), {
        status: request.method === 'POST' && !path.includes('/actions') ? 202 : 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the reading line', () => {
  it('names the warning first and then each decision, in the order of the view', async () => {
    show(['reply', 'refund', 'warning']);
    const found = await readingLine(
      `Read first: 1 warning. Then decide: ${REPLY_SUMMARY}, ${REFUND_SUMMARY}`,
    );
    expect(within(found).getAllByRole('link')).toHaveLength(3);
    for (const link of within(found).getAllByRole('link')) {
      expect(link).toHaveClass('bg-mark', 'text-markink');
    }
  });

  it('counts by component and tone, never by words', async () => {
    show(['words', 'refund'], [refundOffer]);
    const found = await readingLine(`Decide: ${REFUND_SUMMARY}`);
    expect(found).not.toHaveTextContent('Read first');
  });

  it('is absent without a decision, also when there is a warning', async () => {
    show(['warning'], []);
    expect(await screen.findByText('No action is proposed.')).toBeInTheDocument();
    expect(line()).not.toBeInTheDocument();
  });

  it.each([
    ['was requested', { ...refundOffer, blocked: 'already_requested' as const }],
    ['the server can not describe', { ...refundOffer, summary: null }],
  ])('leaves out a decision that %s', async (_what, offer) => {
    show(['refund', 'reply'], [offer, replyOffer]);
    const found = await readingLine(`Decide: ${REPLY_SUMMARY}`);
    expect(within(found).getAllByRole('link')).toHaveLength(1);
  });

  it('leaves out offers of another revision than the one on the screen', async () => {
    show(['refund']);
    await readingLine('Decide:');
    act(() => {
      server.actions = { surfaceRev: 2, offers: [refundOffer], actions: [record('executed')] };
    });
    const user = userEvent.setup();
    await user.click(await approveButton());
    await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(line()).not.toBeInTheDocument();
    });
  });

  it('leaves out a decision the person rejected', async () => {
    const user = show(['refund', 'reply']);
    await readingLine(`Decide: ${REFUND_SUMMARY}, ${REPLY_SUMMARY}`);
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await user.type(await screen.findByLabelText('Reason'), 'Wrong order');
    await user.click(screen.getByRole('button', { name: 'Reject proposal' }));
    await waitFor(() => {
      expect(line()).toHaveTextContent(new RegExp(`^Decide: ${REPLY_SUMMARY}$`));
    });
    expect(result()).toHaveTextContent(
      `Proposal rejected: ${REFUND_SUMMARY}. Your reason is stored. Nothing ran, and no run was started.`,
    );
  });

  it('leads to the passage, and opens the Case tab for it', async () => {
    const user = show(['refund', 'warning'], [refundOffer]);
    const found = await readingLine('Read first: 1 warning.');
    const caseTab = screen.getByRole('button', { name: 'Case' });
    await user.click(screen.getByRole('button', { name: 'Activity' }));
    expect(caseTab).not.toHaveClass('one-pane:border-accent');

    await user.click(within(found).getByRole('link', { name: '1 warning' }));
    expect(caseTab).toHaveClass('one-pane:border-accent');
    expect(passage('warning')).toHaveFocus();

    await user.click(within(found).getByRole('link', { name: REFUND_SUMMARY }));
    expect(passage('refund')).toHaveFocus();
  });
});

describe('the server check', () => {
  const listed = () =>
    within(screen.getByRole('list', { name: 'Proposed actions' }))
      .getAllByRole('listitem')
      .map((item) => item.firstElementChild?.textContent);

  it('lists the proposals in the order of the view, whatever order the server gives', async () => {
    show(['reply', 'warning', 'refund'], [refundOffer, replyOffer]);
    await readingLine(`${REPLY_SUMMARY}, ${REFUND_SUMMARY}`);
    expect(listed()).toEqual([REPLY_SUMMARY, REFUND_SUMMARY]);
  });

  it('puts a proposal that is not on the screen last', async () => {
    show(['refund'], [replyOffer, refundOffer]);
    await readingLine(REFUND_SUMMARY);
    expect(listed()).toEqual([REFUND_SUMMARY, REPLY_SUMMARY]);
  });
});

describe('order numbers and dates', () => {
  it('stay on one line in the reading line, the record pane and the dialog', async () => {
    const id = 'ORD-0A1B2C';
    const summary = `Refund 57.00 EUR on order ${id}`;
    const user = show(['refund'], [{ ...refundOffer, summary }]);
    const held = (root: Element | null) =>
      [...(root?.querySelectorAll('.whitespace-nowrap') ?? [])].filter(
        ({ textContent }) => textContent === id,
      );
    expect(held(await readingLine(`Decide: ${summary}`))).toHaveLength(1);
    expect(held(screen.getByRole('list', { name: 'Proposed actions' }))).toHaveLength(1);

    await user.click(await screen.findByRole('button', { name: `Approve ${summary}` }));
    const asked = screen.getByRole('dialog', { name: `${summary}?` });
    expect(within(asked).getByText(`${id}?`)).toHaveClass('whitespace-nowrap');
  });
});

describe('an edited reply beside another action', () => {
  const draft = () => screen.getByLabelText<HTMLTextAreaElement>('Draft text');
  const question = () => screen.getByLabelText('Question for the agent');
  const investigate = () => screen.getByRole('button', { name: 'Investigate' });
  const asking = () => screen.queryByRole('dialog', { name: 'Start a new run?' });
  const questions = () => server.posted.filter(({ path }) => path.endsWith('/messages'));

  it.each<[string, ActionStatus]>([
    ['done', 'executed'],
    ['waiting', 'pending_approval'],
    ['denied', 'denied'],
    ['failed', 'failed'],
  ])('keeps its text when the refund is %s, and then sends it', async (_what, status) => {
    server.answer = record(status);
    const user = show(['refund', 'reply']);
    const field = await screen.findByLabelText<HTMLTextAreaElement>('Draft text');
    await user.type(field, ' Sorry.');
    field.setSelectionRange(3, 5);
    await user.click(await approveButton());
    await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(result()).not.toBeEmptyDOMElement();
    });

    expect(draft()).toBe(field);
    expect(field).toHaveValue('We refunded the order. Sorry.');
    expect([field.selectionStart, field.selectionEnd]).toEqual([3, 5]);

    await user.click(screen.getByRole('button', { name: 'Request revision' }));
    await waitFor(() => {
      expect(server.posted).toHaveLength(2);
    });
    expect(server.posted[1]?.body).toMatchObject({
      elementId: 'reply',
      event: 'revise',
      payload: { body: 'We refunded the order. Sorry.' },
    });
  });

  it('keeps its text when a reject is cancelled, and the card can be rejected again', async () => {
    const user = show(['refund', 'reply']);
    await user.type(await screen.findByLabelText('Draft text'), ' Sorry.');
    const reject = screen.getByRole('button', { name: 'Reject' });
    await user.click(reject);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(draft()).toHaveValue('We refunded the order. Sorry.');
    await waitFor(() => {
      expect(reject).not.toHaveAttribute('aria-disabled');
    });
  });

  it('is named before a question starts a run that may replace it', async () => {
    const user = show(['refund', 'reply']);
    await user.type(await screen.findByLabelText('Draft text'), ' Sorry.');
    await user.type(question(), 'Why?');
    await user.click(investigate());

    expect(asking()).toHaveAccessibleDescription('Your changes to the reply may be replaced.');
    const [stay, start] = within(asking() ?? document.body).getAllByRole('button');
    expect(stay).toHaveAccessibleName('Stay');
    expect(stay).toHaveFocus();
    await user.click(stay ?? document.body);
    expect(asking()).not.toBeInTheDocument();
    expect(investigate()).toHaveFocus();
    expect(questions()).toEqual([]);
    expect(question()).toHaveValue('Why?');
    expect(draft()).toHaveValue('We refunded the order. Sorry.');

    await user.click(investigate());
    expect(start).toHaveAccessibleName('Start run');
    await user.click(screen.getByRole('button', { name: 'Start run' }));
    expect(asking()).not.toBeInTheDocument();
    await waitFor(() => {
      expect(questions()).toHaveLength(1);
    });
    expect(investigate()).toHaveFocus();
  });

  it('is not asked about when the reply is as the agent wrote it', async () => {
    const user = show(['refund', 'reply']);
    await user.type(await screen.findByLabelText('Draft text'), '!{Backspace}');
    await user.type(question(), 'Why?');
    await user.click(investigate());
    expect(asking()).not.toBeInTheDocument();
    await waitFor(() => {
      expect(questions()).toHaveLength(1);
    });
  });
});

describe('a command that starts a run beside a changed reply', () => {
  const MORE = ' Sorry.';
  const CHANGED = `${REPLY.args.body}${MORE}`;
  const asking = () => screen.queryByRole('dialog', { name: 'Start a new run?' });
  const activity = () => within(screen.getByRole('region', { name: 'Activity' }));
  const requests = () => within(screen.getByRole('region', { name: 'Record' }));
  const reply = () => screen.getByRole('region', { name: 'Reply' });
  const draft = () => within(reply()).getByLabelText('Draft text');
  const inSecond = () => within(screen.getByRole('region', { name: 'Second reply' }));
  const waiting = { ...record('pending_approval'), args: { ...REFUND.args } };
  const rejectRequest = () => requests().getByRole('button', { name: 'Reject this request' });

  const commands = [
    [
      'Retry run',
      ['reply'],
      { run: 'interrupted' },
      () => activity().getByRole('button', { name: 'Retry run' }),
      '/retry',
    ],
    [
      'the answers of a form',
      ['reply', 'facts'],
      {},
      () => screen.getByRole('button', { name: 'Send answers' }),
      '/interactions',
    ],
    [
      'the revision of another reply',
      ['reply', 'second'],
      {},
      () => inSecond().getByRole('button', { name: 'Request revision' }),
      '/interactions',
    ],
  ] as const satisfies readonly (readonly [
    string,
    readonly string[],
    Shown,
    () => HTMLElement,
    string,
  ])[];

  /** A revision needs a changed text, which it sends, so that text alone asks nothing. */
  async function prepare(user: ReturnType<typeof show>, children: readonly string[]) {
    if (children.includes('second')) await user.type(inSecond().getByLabelText('Draft text'), MORE);
  }

  it.each(commands)('%s asks first, and Stay keeps everything', async (...command) => {
    const [, children, shown, button] = command;
    const user = show(children, undefined, shown);
    await screen.findByRole('region', { name: 'Reply' });
    await prepare(user, children);
    await user.type(draft(), MORE);
    const opener = button();
    await user.click(opener);

    expect(asking()).toHaveAccessibleDescription('Your changes to the reply may be replaced.');
    expect(server.posted).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Stay' }));

    expect(asking()).not.toBeInTheDocument();
    expect(draft()).toHaveValue(CHANGED);
    await waitFor(() => {
      expect(opener).toHaveFocus();
      expect(opener).not.toHaveAttribute('aria-disabled');
    });
    expect(server.posted).toEqual([]);
  });

  it.each(commands)('%s goes out once after Start run', async (...command) => {
    const [, children, shown, button, path] = command;
    const user = show(children, undefined, shown);
    await screen.findByRole('region', { name: 'Reply' });
    await prepare(user, children);
    await user.type(draft(), MORE);
    await user.click(button());
    await user.dblClick(screen.getByRole('button', { name: 'Start run' }));

    await waitFor(() => {
      expect(server.posted).toHaveLength(1);
    });
    expect(server.posted[0]?.path.endsWith(path)).toBe(true);
    expect(asking()).not.toBeInTheDocument();
  });

  it.each(commands)('%s does not ask without a change', async (...command) => {
    const [, children, shown, button] = command;
    const user = show(children, undefined, shown);
    await screen.findByRole('region', { name: 'Reply' });
    await prepare(user, children);
    await user.click(button());

    expect(asking()).not.toBeInTheDocument();
    await waitFor(() => {
      expect(server.posted).toHaveLength(1);
    });
  });

  it('the reject of a waiting request asks before the reason is typed', async () => {
    const user = show(['refund', 'reply'], undefined, { actions: [waiting] });
    await user.type(await screen.findByLabelText('Draft text'), MORE);
    await user.click(rejectRequest());
    expect(asking()).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stay' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(rejectRequest());
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const reason = await screen.findByRole('dialog', { name: 'Reject this request?' });
    await user.click(within(reason).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(rejectRequest()).toHaveFocus();
    });
    expect(server.posted).toEqual([]);
    expect(draft()).toHaveValue(CHANGED);
  });

  it('a retry after a lost answer asks only for what it does not carry, and keeps its id', async () => {
    server.lost = true;
    const user = show(['reply']);
    await user.type(await screen.findByLabelText('Draft text'), MORE);
    await user.click(screen.getByRole('button', { name: 'Request revision' }));
    const again = await screen.findByRole('button', { name: 'Retry the request' });
    expect(asking()).not.toBeInTheDocument();

    await user.click(again);
    await waitFor(() => {
      expect(server.posted).toHaveLength(2);
    });
    await waitFor(() => {
      expect(again).not.toHaveAttribute('aria-disabled');
    });

    await user.type(draft(), ' Really.');
    await user.click(again);
    expect(asking()).toBeInTheDocument();
    expect(server.posted).toHaveLength(2);
    server.lost = false;
    await user.click(screen.getByRole('button', { name: 'Start run' }));
    await waitFor(() => {
      expect(server.posted).toHaveLength(3);
    });
    const ids = server.posted.map(({ body }) => Interaction.parse(body).clientEventId);
    expect(new Set(ids).size).toBe(1);
  });
});

describe('a command that starts a run beside a changed note or form', () => {
  const asking = () => screen.queryByRole('dialog', { name: 'Start a new run?' });
  const activity = () => within(screen.getByRole('region', { name: 'Activity' }));
  const noteText = () =>
    within(screen.getByRole('region', { name: 'Note' })).getByLabelText('Draft text');
  const answer = () => screen.getByLabelText('Tracking number');
  const sendAnswers = () => screen.getByRole('button', { name: 'Send answers' });
  const revise = () => screen.getByRole('button', { name: 'Request revision' });
  const stay = () => screen.getByRole('button', { name: 'Stay' });
  const waiting = { ...record('pending_approval'), args: { ...REFUND.args } };

  const changes = [
    ['note', 'the note', noteText, `${NOTE.args.body} More.`],
    ['facts', 'the form', answer, ' More.'],
  ] as const;
  const commands = [
    [
      'Investigate',
      {},
      async (user: ReturnType<typeof show>) => {
        await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
        await user.click(screen.getByRole('button', { name: 'Investigate' }));
      },
    ],
    [
      'Retry run',
      { run: 'interrupted' },
      async (user: ReturnType<typeof show>) => {
        await user.click(activity().getByRole('button', { name: 'Retry run' }));
      },
    ],
    [
      'the reject of a waiting request',
      { actions: [waiting] },
      async (user: ReturnType<typeof show>) => {
        await user.click(screen.getByRole('button', { name: 'Reject this request' }));
      },
    ],
  ] as const satisfies readonly (readonly [
    string,
    Shown,
    (user: ReturnType<typeof show>) => Promise<void>,
  ])[];

  const everyPair = changes.flatMap((change) =>
    commands.map((command) => [command[0], change[1], change, command] as const),
  );

  it.each(everyPair)('%s asks about %s, and Stay keeps it', async (_command, _what, ...pair) => {
    const [[elementId, named, field, value], [, shown, start]] = pair;
    const user = show(['refund', elementId], [refundOffer], shown);
    await approveButton();
    await user.type(field(), ' More.');
    await start(user);

    expect(asking()).toHaveAccessibleDescription(`Your changes to ${named} may be replaced.`);
    expect(server.posted).toEqual([]);
    await user.click(stay());
    expect(asking()).not.toBeInTheDocument();
    expect(field()).toHaveValue(value);
    expect(server.posted).toEqual([]);
  });

  it.each(everyPair)('%s does not ask without a change to %s', async (...row) => {
    const [, , [elementId, , field], [, shown, start]] = row;
    const user = show(['refund', elementId], [refundOffer], shown);
    await approveButton();
    await user.type(field(), '!{Backspace}');
    await start(user);
    expect(asking()).not.toBeInTheDocument();
  });

  it('names everything that has changes', async () => {
    const user = show(['reply', 'note', 'facts']);
    await screen.findByRole('region', { name: 'Reply' });
    for (const field of screen.getAllByLabelText('Draft text')) await user.type(field, '!');
    await user.type(answer(), 'TRK-1');
    await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Investigate' }));
    expect(asking()).toHaveAccessibleDescription(
      'Your changes to the reply, the note and the form may be replaced.',
    );
  });

  it('a form does not ask about its own answers', async () => {
    const user = show(['facts', 'note']);
    await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
    await user.click(sendAnswers());
    expect(asking()).not.toBeInTheDocument();
    await waitFor(() => {
      expect(server.posted).toHaveLength(1);
    });
    expect(server.posted[0]?.body).toMatchObject({ payload: { tracking: 'TRK-1' } });
  });

  it('a form asks about a changed note only, and after Stay its answers are still protected', async () => {
    const user = show(['facts', 'note']);
    await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
    await user.type(noteText(), '!');
    await user.click(sendAnswers());
    expect(asking()).toHaveAccessibleDescription('Your changes to the note may be replaced.');
    await user.click(stay());
    expect(answer()).toHaveValue('TRK-1');

    await user.click(revise());
    expect(asking()).toHaveAccessibleDescription('Your changes to the form may be replaced.');
    await user.click(stay());
    expect(noteText()).toHaveValue(`${NOTE.args.body}!`);
    expect(server.posted).toEqual([]);

    await waitFor(() => {
      expect(sendAnswers()).not.toHaveAttribute('aria-disabled');
    });
    await user.click(sendAnswers());
    await user.click(screen.getByRole('button', { name: 'Start run' }));
    await waitFor(() => {
      expect(server.posted).toHaveLength(1);
    });
    expect(server.posted[0]?.body).toMatchObject({ payload: { tracking: 'TRK-1' } });
  });

  it('a retry asks about answers that were changed after they went out', async () => {
    server.lost = true;
    const user = show(['facts']);
    await user.type(await screen.findByLabelText('Tracking number'), 'TRK-1');
    await user.click(sendAnswers());
    const again = await screen.findByRole('button', { name: 'Retry the request' });
    await user.click(again);
    expect(asking()).not.toBeInTheDocument();
    await waitFor(() => {
      expect(server.posted).toHaveLength(2);
      expect(again).not.toHaveAttribute('aria-disabled');
    });

    await user.type(answer(), '2');
    await user.click(again);
    expect(asking()).toHaveAccessibleDescription('Your changes to the form may be replaced.');
    expect(server.posted).toHaveLength(2);
  });
});

describe('the reading line while a decision is on its way', () => {
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  function hold() {
    const late = Promise.withResolvers<undefined>();
    server.held = late.promise;
    return () =>
      act(async () => {
        late.resolve(undefined);
        await late.promise;
      });
  }

  async function approve(user: ReturnType<typeof show>) {
    await user.click(await approveButton());
    await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));
  }

  it('leaves out an approved action, and keeps the other decisions', async () => {
    const user = show(['refund', 'reply']);
    await readingLine(`Decide: ${REFUND_SUMMARY}, ${REPLY_SUMMARY}`);
    const release = hold();
    await approve(user);
    expect(line()).toHaveTextContent(new RegExp(`^Decide: ${REPLY_SUMMARY}$`));

    server.actions = {
      surfaceRev: 1,
      offers: [{ ...refundOffer, blocked: 'already_requested' }, replyOffer],
      actions: [record('executed')],
    };
    const shown = new Set<string | undefined>();
    const observer = new MutationObserver(() => shown.add(line()?.textContent));
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    await release();
    const proposed = screen.getByRole('list', { name: 'Proposed actions' });
    await waitFor(() => {
      expect(result()).toHaveTextContent(`Done: ${REFUND_SUMMARY}.`);
      expect(proposed).toHaveTextContent(/Already/);
    });
    observer.disconnect();
    expect([...shown]).toEqual([line()?.textContent]);
    expect(line()).toHaveTextContent(new RegExp(`^Decide: ${REPLY_SUMMARY}$`));
  });

  it('is gone when nothing else is open, and back after an unknown result until its retry', async () => {
    const user = show(['refund'], [refundOffer]);
    await readingLine('Decide:');
    const release = hold();
    server.lost = true;
    await approve(user);
    expect(line()).not.toBeInTheDocument();

    await release();
    await waitFor(() => {
      expect(result()).toHaveTextContent('Result not known');
    });
    await readingLine(`Decide: ${REFUND_SUMMARY}`);

    hold();
    await user.click(screen.getByRole('button', { name: 'Retry the request' }));
    expect(line()).not.toBeInTheDocument();
  });

  it('shows what the server still lists after a refusal', async () => {
    const user = show(['refund', 'reply']);
    await readingLine('Decide:');
    const release = hold();
    server.answer = record('failed');
    await approve(user);
    expect(line()).toHaveTextContent(new RegExp(`^Decide: ${REPLY_SUMMARY}$`));
    await release();
    await readingLine(`Decide: ${REFUND_SUMMARY}, ${REPLY_SUMMARY}`);
  });

  it('leaves out a note that is being added', async () => {
    const user = show(['refund', 'note'], [refundOffer, noteOffer]);
    await readingLine(`Decide: ${REFUND_SUMMARY}, ${NOTE_SUMMARY}`);
    hold();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add note' })).not.toHaveAttribute('aria-disabled');
    });
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    expect(line()).toHaveTextContent(new RegExp(`^Decide: ${REFUND_SUMMARY}$`));
  });

  it('leaves out a proposal whose rejection is on its way, and says so once its dialog is closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show(['refund', 'reply']);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    await readingLine('Decide:');
    const release = hold();
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await user.type(await screen.findByLabelText('Reason'), 'Wrong order');
    await user.click(screen.getByRole('button', { name: 'Reject proposal' }));
    expect(line()).toHaveTextContent(new RegExp(`^Decide: ${REPLY_SUMMARY}$`));
    const sign = () => screen.getByRole('status', { name: 'Action in progress', hidden: true });
    expect(sign()).toBeEmptyDOMElement();

    await pass(10_000);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(sign()).toHaveTextContent(
      `In progress: rejecting the proposal “${REFUND_SUMMARY}”. The result is not known yet.`,
    );
    expect(line()).toHaveTextContent(new RegExp(`^Decide: ${REPLY_SUMMARY}$`));
    await release();
    await waitFor(() => {
      expect(result()).toHaveTextContent(`Proposal rejected: ${REFUND_SUMMARY}.`);
    });
    expect(sign()).toBeEmptyDOMElement();
  });
});

describe('the confirmation before a reply is sent', () => {
  const sendButton = () => screen.getByRole('button', { name: 'Send reply…' });
  const confirmation = () =>
    screen.getByRole('dialog', { name: 'Send this reply to the customer?' });
  const confirm = () => within(confirmation()).getByRole('button', { name: 'Send reply' });

  async function open() {
    const user = show(['reply'], [replyOffer]);
    await waitFor(() => {
      expect(sendButton()).not.toHaveAttribute('aria-disabled');
    });
    await user.click(sendButton());
    return user;
  }

  it('shows the whole text, says what happens, and sends nothing yet', async () => {
    await open();

    expect(confirmation()).toHaveAccessibleDescription(
      'It runs as soon as you confirm, and you cannot take it back. In this version sending is simulated: no message reaches the customer.',
    );
    expect(
      within(confirmation()).getByRole('region', { name: 'Text of the reply' }),
    ).toHaveTextContent(REPLY.args.body);
    expect(within(confirmation()).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(server.posted).toEqual([]);
  });

  it.each(['Cancel', '{Escape}'])('sends nothing on %s, and can be sent again', async (way) => {
    const user = await open();
    if (way === 'Cancel') {
      await user.click(within(confirmation()).getByRole('button', { name: way }));
    } else await user.keyboard(way);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(sendButton()).toHaveFocus();
      expect(sendButton()).not.toHaveAttribute('aria-disabled');
    });
    expect(server.posted).toEqual([]);
    expect(result()).toBeEmptyDOMElement();
  });

  it('sends one request for two fast clicks, and names it in the result', async () => {
    server.answer = record('executed', REPLY_SUMMARY);
    await open();
    const button = confirm();
    act(() => {
      button.click();
      button.click();
    });

    await waitFor(() => {
      expect(result()).toHaveTextContent(`Done: ${REPLY_SUMMARY}.`);
    });
    expect(server.posted).toHaveLength(1);
    expect(ActionRequest.parse(server.posted[0]?.body)).toMatchObject({
      elementId: 'reply',
      args: REPLY.args,
      surfaceRev: 1,
    });
  });

  it('keeps an unknown result unknown, and its key for the retry', async () => {
    server.lost = true;
    const user = await open();
    await user.click(confirm());
    await waitFor(() => {
      expect(result()).toHaveTextContent('No answer from the server, so nothing is shown as done.');
    });
    expect(result()).not.toHaveTextContent(/Done:|Not done/);

    await user.click(await screen.findByRole('button', { name: 'Retry the request' }));
    await waitFor(() => {
      expect(server.posted).toHaveLength(2);
    });
    const keys = server.posted.map(({ body }) => ActionRequest.parse(body).idempotencyKey);
    expect(new Set(keys).size).toBe(1);
  });
});

describe.each([
  {
    what: 'Approve',
    opener: `Approve ${REFUND_SUMMARY}`,
    title: `${REFUND_SUMMARY}?`,
    confirm: 'Approve',
    pending: 'Approving…',
    summary: REFUND_SUMMARY,
    other: 'Send reply…',
  },
  {
    what: 'Send reply',
    opener: 'Send reply…',
    title: 'Send this reply to the customer?',
    confirm: 'Send reply',
    pending: 'Sending…',
    summary: REPLY_SUMMARY,
    other: `Approve ${REFUND_SUMMARY}`,
  },
])('while $what waits for its answer', ({ opener, title, confirm, pending, summary, other }) => {
  const SLOW = 'This is taking longer than usual.';
  const RUNNING = `In progress: ${summary}. The result is not known yet.`;
  const open = () => screen.queryByRole('dialog', { name: title });
  const inDialog = () => within(screen.getByRole('dialog', { name: title }));
  const card = (name: string) => screen.getByRole('button', { name });
  /** Also while a dialog hides the page from screen readers. */
  const sign = () => screen.getByRole('status', { name: 'Action in progress', hidden: true });
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  async function usable(name: string) {
    await waitFor(() => {
      expect(card(name)).not.toHaveAttribute('aria-disabled');
    });
    return card(name);
  }

  function start(children: readonly string[] = ['refund', 'reply']) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show(children);
    return userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
  }

  /** Confirms it, and keeps the answer back until the returned function is called. */
  async function confirmAndHold(user: ReturnType<typeof userEvent.setup>) {
    const late = Promise.withResolvers<undefined>();
    server.held = late.promise;
    server.answer = record('executed', summary);
    await user.click(await usable(opener));
    await user.click(inDialog().getByRole('button', { name: confirm }));
    return () =>
      act(async () => {
        late.resolve(undefined);
        await late.promise;
      });
  }

  async function closeSlow(user: ReturnType<typeof userEvent.setup>, way = 'Close') {
    await pass(10_000);
    if (way === 'Close') await user.click(inDialog().getByRole('button', { name: way }));
    else await user.keyboard(way);
    expect(open()).not.toBeInTheDocument();
  }

  it('the dialog stays open and says so once, until the answer', async () => {
    const user = start();
    const answer = await confirmAndHold(user);

    const button = inDialog().getByRole('button', { name: pending });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    expect(inDialog().getByRole('status')).toHaveTextContent(new RegExp(`^${pending}$`));
    expect(inDialog().getByRole('button', { name: 'Cancel' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Escape}');
    expect(open()).toBeInTheDocument();
    expect(sign()).toBeEmptyDOMElement();

    await answer();
    await waitFor(() => {
      expect(open()).not.toBeInTheDocument();
    });
    expect(result()).toHaveTextContent(`Done: ${summary}.`);
    await waitFor(() => {
      expect(result()).toHaveFocus();
    });
    expect(server.posted).toHaveLength(1);
  });

  it('two fast clicks and a later one send one request', async () => {
    const user = start();
    server.held = new Promise(() => undefined);
    await user.click(await usable(opener));
    const button = inDialog().getByRole('button', { name: confirm });
    act(() => {
      button.click();
      button.click();
    });
    await user.click(inDialog().getByRole('button', { name: pending }));

    expect(open()).toBeInTheDocument();
    expect(server.posted).toHaveLength(1);
  });

  it('the dialog says after 10 seconds that it takes longer', async () => {
    const user = start();
    await confirmAndHold(user);
    await pass(9000);
    expect(screen.queryByText(SLOW)).not.toBeInTheDocument();
    await pass(1000);

    expect(inDialog().getByRole('status')).toHaveTextContent(SLOW);
    expect(inDialog().getByRole('button', { name: 'Close' })).not.toHaveAttribute('aria-disabled');
    expect(inDialog().getByRole('button', { name: pending })).toHaveAttribute('aria-busy', 'true');
  });

  it('Cancel becomes Close when the dialog can be closed, keeps the focus and is not announced', async () => {
    const user = start();
    await confirmAndHold(user);
    const button = inDialog().getByRole('button', { name: 'Cancel' });
    await user.click(button);
    expect(button).toHaveFocus();
    await pass(9000);
    expect(button).toHaveAccessibleName('Cancel');
    await pass(1000);

    expect(button).toHaveAccessibleName('Close');
    expect(button).toHaveFocus();
    expect(inDialog().queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(inDialog().getByRole('status')).toHaveTextContent(
      /^This is taking longer than usual\.$/,
    );
    expect(button.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });

  it.each(['Close', '{Escape}'])(
    'the page says so after %s, until the result takes its place',
    async (way) => {
      const user = start();
      const answer = await confirmAndHold(user);
      await closeSlow(user, way);

      expect(sign()).toHaveTextContent(RUNNING);
      await pass(100);
      expect(sign()).toHaveFocus();
      expect(result()).toBeEmptyDOMElement();
      expect(server.posted).toHaveLength(1);

      await answer();
      await waitFor(() => {
        expect(result()).toHaveTextContent(`Done: ${summary}.`);
      });
      expect(sign()).toBeEmptyDOMElement();
      expect(result()).toHaveFocus();
      expect(server.posted).toHaveLength(1);
    },
  );

  it('the same action cannot be sent again after closing', async () => {
    const user = start();
    await confirmAndHold(user);
    await closeSlow(user);
    await pass(100);
    expect(card(opener)).toHaveAttribute('aria-disabled', 'true');

    await user.click(await usable(other));
    expect(result()).toHaveTextContent('Not sent: wait for the answer to the previous request.');
    await user.click(await usable(opener));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sign()).toHaveTextContent(RUNNING);
    expect(server.posted).toHaveLength(1);
  });

  describe.each([
    ['with the dialog open', false],
    ['after closing', true],
  ])('%s', (_when, closed) => {
    it('a refusal is shown on the page', async () => {
      const user = start();
      const answer = await confirmAndHold(user);
      server.answer = record('denied', summary);
      if (closed) await closeSlow(user);
      await answer();

      await waitFor(() => {
        expect(result()).toHaveTextContent(`Error: Not done: ${summary}. The server denied it`);
      });
      expect(open()).not.toBeInTheDocument();
      expect(sign()).toBeEmptyDOMElement();
      await pass(100);
      expect(result()).toHaveFocus();
    });

    it('an unknown result stays unknown and keeps its key', async () => {
      const user = start();
      const answer = await confirmAndHold(user);
      server.lost = true;
      if (closed) await closeSlow(user);
      await answer();

      await waitFor(() => {
        expect(result()).toHaveTextContent('Warning: Result not known.');
      });
      expect(open()).not.toBeInTheDocument();
      expect(sign()).toBeEmptyDOMElement();
      await pass(100);
      expect(result()).toHaveFocus();

      await user.click(await screen.findByRole('button', { name: 'Retry the request' }));
      await waitFor(() => {
        expect(server.posted).toHaveLength(2);
      });
      const keys = server.posted.map(({ body }) => ActionRequest.parse(body).idempotencyKey);
      expect(new Set(keys).size).toBe(1);
    });
  });

  it('the result of an earlier action is gone, and so is its retry', async () => {
    const user = start();
    server.lost = true;
    await user.click(await usable(other));
    const first = screen.getByRole('dialog');
    await user.click(
      within(first).getByRole('button', { name: confirm === 'Approve' ? 'Send reply' : 'Approve' }),
    );
    await waitFor(() => {
      expect(result()).toHaveTextContent('Result not known');
    });
    expect(screen.getByRole('button', { name: 'Retry the request' })).toBeInTheDocument();

    server.lost = false;
    await confirmAndHold(user);
    await closeSlow(user);

    expect(result()).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: /Retry the request|Sending…/ })).toBeNull();
    expect(sign()).toHaveTextContent(RUNNING);
  });

  it('the dialog no longer leads to a warning', async () => {
    const user = start(['refund', 'reply', 'warning']);
    await confirmAndHold(user);
    expect(inDialog().getByText('1 warning in this view.')).toBeInTheDocument();
    expect(inDialog().queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('the confirmation before Approve', () => {
  it('promises no limit for an escalation, which has none', async () => {
    const summary = 'Escalate this case. Reason: locked account.';
    const user = show(
      ['escalate'],
      [{ elementId: 'escalate', ...ESCALATE, summary, requiredRole: null, blocked: null }],
    );
    await user.click(await screen.findByRole('button', { name: `Approve ${summary}` }));

    expect(screen.getByRole('dialog', { name: `${summary}?` })).toHaveAccessibleDescription(
      'No limit applies: it runs as soon as you approve.',
    );
  });

  it('says what the server would do, with the agent’s reason apart, and focuses Cancel', async () => {
    const user = show(['refund', 'warning'], [refundOffer]);
    await user.click(await approveButton());

    expect(dialog()).toHaveAccessibleDescription(
      'The server checks your limit. Within it, the refund runs at once. Above it, nothing runs before a person with a higher limit approves it.',
    );
    expect(dialog()).toHaveTextContent(`Agent's reason${RATIONALE}`);
    expect(dialog()).toHaveTextContent('1 warning in this view. Read it before you decide.');
    const [cancel, approve] = within(dialog()).getAllByRole('button');
    expect(cancel).toHaveAccessibleName('Cancel');
    expect(cancel).toHaveFocus();
    expect(approve).toHaveAccessibleName('Approve');
    expect(server.posted).toEqual([]);
  });

  it.each(['Cancel', '{Escape}'])(
    'sends nothing on %s and leaves the card as it was',
    async (way) => {
      const user = show(['refund', 'reply']);
      await user.type(await screen.findByLabelText('Draft text'), ' Sorry.');
      const button = await approveButton();
      await user.click(button);
      if (way === 'Cancel') await user.click(within(dialog()).getByRole('button', { name: way }));
      else await user.keyboard(way);

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(button).toHaveFocus();
        expect(button).not.toHaveAttribute('aria-disabled');
      });
      expect(server.posted).toEqual([]);
      expect(result()).toBeEmptyDOMElement();
      expect(screen.getByLabelText('Draft text')).toHaveValue('We refunded the order. Sorry.');
    },
  );

  it('leads to the card on Cancel when its buttons went while the dialog was open', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    server.snapshot = snapshot(1, null, { surface: view(['refund']) });
    server.actions = { surfaceRev: 1, offers: [refundOffer], actions: [] };
    render(
      <QueryClientProvider client={client}>
        <Investigation sessionId={sessionId} snapshot={server.snapshot} caseRecord={caseRecord} />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    const button = await approveButton();
    await user.click(button);

    server.actions = {
      surfaceRev: 1,
      offers: [{ ...refundOffer, blocked: 'already_requested' }],
      actions: [record('executed')],
    };
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(button).not.toBeInTheDocument();
    });
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(passage('refund')).toHaveFocus();
    });
    expect(server.posted).toEqual([]);
  });

  it('sends one request on Approve and names the action in the result', async () => {
    const user = show(['refund']);
    await user.click(await approveButton());
    await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(result()).toHaveTextContent(`Done: ${REFUND_SUMMARY}.`);
    });
    expect(server.posted).toHaveLength(1);
    expect(ActionRequest.parse(server.posted[0]?.body)).toMatchObject({
      elementId: 'refund',
      args: REFUND.args,
      surfaceRev: 1,
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(result()).toHaveFocus();
  });

  it('sends nothing when the view changed while the dialog was open', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    server.snapshot = snapshot(1, 'gathering', { surface: view(['refund']) });
    server.actions = { surfaceRev: 1, offers: [refundOffer], actions: [] };
    render(
      <QueryClientProvider client={client}>
        <Investigation sessionId={sessionId} snapshot={server.snapshot} caseRecord={caseRecord} />
      </QueryClientProvider>,
    );
    await user.click(await approveButton());
    act(() => {
      FakeEventSource.instances[0]?.send(2, {
        type: 'surface.snapshot',
        payload: { rev: 2, surface: view(['refund', 'warning'], 2) },
      });
    });
    await user.click(within(dialog()).getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(result()).toHaveTextContent('Not done: the card changed since you saw it.');
    });
    expect(server.posted).toEqual([]);
  });

  it('closes for the warning and leads there, without sending', async () => {
    const user = show(['refund', 'warning'], [refundOffer]);
    await user.click(await approveButton());
    await user.click(within(dialog()).getByRole('link', { name: '1 warning in this view.' }));

    await waitFor(() => {
      expect(passage('warning')).toHaveFocus();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(server.posted).toEqual([]);
  });
});
