import {
  newId,
  type Message,
  type ServerEvent,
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
  events,
  runId,
  sessionId,
  snapshot,
} from './fake-event-source';

type Tool = Extract<ServerEvent, { type: 'tool.started' }>['payload']['tool'];

const MODEL_OFF =
  'The AI model is switched off on this server, so this view was made from the case facts without it.';
const REPLY = 'The parcel is ten days late.';
const ME = globalThis.crypto.randomUUID();
const ORG = globalThis.crypto.randomUUID();
const NO_ACTIONS: SessionActionsResponse = { surfaceRev: null, offers: [], actions: [] };

const POLICIES = {
  items: [
    {
      id: newId('policyVersion'),
      version: 3,
      status: 'active',
      limits: {
        refundApprovalLimitMinor: { tier1: 5000, tier2: 50_000, manager: 500_000, admin: 0 },
      },
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ],
};

const refund = (blocked: 'exceeds_refundable' | null): SessionActionsResponse => ({
  surfaceRev: 0,
  offers: [
    {
      elementId: 'refund',
      actionId: 'issueRefund',
      args: { orderId: 'ORD-91C0D4', amountMinor: 600, currency: 'EUR' },
      summary: 'Refund 6.00 EUR on order ORD-91C0D4',
      requiredRole: 'tier2',
      blocked,
    },
  ],
  actions: [],
});

const server: {
  snapshot: SessionSnapshot;
  actions: [number, unknown];
  policies: [number, unknown];
} = { snapshot: snapshot(0), actions: [200, NO_ACTIONS], policies: [200, POLICIES] };

const VIEW: Surface = {
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 0,
  root: 'root',
  elements: {
    root: { id: 'root', type: 'Stack', v: 1, props: {}, children: ['title', 'reply'] },
    title: { id: 'title', type: 'Heading', v: 1, props: { text: 'Evidence' } },
    reply: {
      id: 'reply',
      type: 'DraftEditor',
      v: 1,
      props: { title: 'Reply', action: { actionId: 'sendReply', args: { body: 'Hello.' } } },
    },
  },
  state: {},
};

const refused = (status: number) => ({
  error: { code: status === 403 ? 'forbidden' : 'internal_error', message: 'no', requestId: 'r' },
});

function show(first: SessionSnapshot, record = caseRecord) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.snapshot = first;
  render(
    <QueryClientProvider client={client}>
      <Investigation sessionId={sessionId} snapshot={first} caseRecord={record} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const numbered = (list: readonly ServerEvent[]) =>
  list.map((event, index) => ({ seq: index + 1, event }));
const lookup = (id: string, tool: Tool, ok: boolean, rowCount?: number): ServerEvent[] => [
  { type: 'tool.started', payload: { runId, toolCallId: id, tool } },
  {
    type: 'tool.finished',
    payload: {
      runId,
      toolCallId: id,
      tool,
      ok,
      summary: ok ? 'read_ok' : 'tool_error',
      ...(rowCount === undefined ? {} : { rowCount }),
    },
  },
];
const said = (text: string): ServerEvent => ({ type: 'text.delta', payload: { runId, text } });
const message = (role: Message['role'], content: string, ofRun = runId): Message => ({
  id: newId('message'),
  runId: ofRun,
  role,
  content,
  createdAt: '2026-12-02T10:00:00.000Z',
});

const pane = (name: string) => screen.getByRole('region', { name });
const latest = () => screen.getByRole('region', { name: 'Latest run' });
const count = (text: string) => screen.queryAllByText(text).length;

beforeEach(() => {
  FakeEventSource.instances = [];
  server.actions = [200, NO_ACTIONS];
  server.policies = [200, POLICIES];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname;
      const [status, body]: [number, unknown] = path.endsWith('/actions')
        ? server.actions
        : path.endsWith('/policies')
          ? server.policies
          : path.endsWith('/me')
            ? [
                200,
                {
                  principal: { userId: ME, organizationId: ORG, role: 'tier1' },
                  organization: { id: ORG, name: 'Harbor Goods', slug: 'harbor' },
                },
              ]
            : [200, server.snapshot];
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the record pane', () => {
  it('has its parts in order, each with a heading', async () => {
    show(snapshot(0));

    await within(pane('Record')).findByText('Refund limits, policy v3');
    expect(
      within(pane('Record'))
        .getAllByRole('heading', { level: 3 })
        .map(({ textContent }) => textContent),
    ).toEqual([
      'Server check',
      'Requests',
      'Case',
      'What the agent read',
      'Refund limits, policy v3',
    ]);
    expect(pane('Record')).toHaveTextContent('From the server, not the agent.');
    expect(pane('Record')).toHaveTextContent('No action is proposed.');
    expect(pane('Record')).toHaveTextContent('Nothing was requested yet.');
  });

  it('says what "Can be sent" means and which role is needed', async () => {
    server.actions = [200, refund(null)];
    show(snapshot(0));

    const offer = await within(pane('Record')).findByRole('list', { name: 'Proposed actions' });
    expect(offer).toHaveTextContent('Refund 6.00 EUR on order ORD-91C0D4');
    expect(within(offer).getByText('Can be sent')).toBeInTheDocument();
    expect(within(offer).getByText('Needs approval by a tier 2 agent')).toBeInTheDocument();
    expect(pane('Record')).toHaveTextContent(
      '“Can be sent” means the server would accept the request now. It does not mean the action is right.',
    );
  });

  it('gives the reason when a proposal cannot be sent', async () => {
    server.actions = [200, refund('exceeds_refundable')];
    show(snapshot(0));

    expect(
      await within(pane('Record')).findByText(
        'Not available: the amount is more than can still be refunded on this order.',
      ),
    ).toBeInTheDocument();
    expect(within(pane('Record')).queryByText('Can be sent')).toBeNull();
  });

  it('says who requested what, when, and until when it waits', async () => {
    const { offers } = refund(null);
    const [offer] = offers;
    if (!offer) throw new Error('No offer');
    const { elementId, actionId, args, summary } = offer;
    server.actions = [
      200,
      {
        surfaceRev: 0,
        offers: [],
        actions: [
          {
            id: newId('actionRecord'),
            sessionId,
            elementId,
            actionId,
            args,
            summary,
            status: 'pending_approval',
            requestedBy: { userId: ME, name: 'Tess Tier' },
            createdAt: '2026-12-11T09:00:00.000Z',
            executedAt: null,
            denialReason: null,
            decisionReason: null,
            approval: {
              id: newId('approval'),
              requiredRole: 'tier2',
              status: 'pending',
              expiresAt: '2026-12-12T09:00:00.000Z',
              decidedBy: null,
              decidedAt: null,
              reason: null,
            },
          },
        ],
      } satisfies SessionActionsResponse,
    ];
    show(snapshot(0));

    const requests = await within(pane('Record')).findByRole('list', { name: 'Requests' });
    expect(requests).toHaveTextContent('Status: Waiting for approval');
    expect(requests).toHaveTextContent('Requested by Tess Tier, 11 Dec 2026, 09:00 UTC');
    expect(requests).toHaveTextContent('Waits until 12 Dec 2026, 09:00 UTC');
  });

  it.each([
    [null, 'Unassigned'],
    [ME, 'You'],
    [globalThis.crypto.randomUUID(), 'Assigned'],
  ])('names the assignee %s as "%s"', async (assigneeUserId, words) => {
    show(snapshot(0), { ...caseRecord, assigneeUserId });

    await waitFor(() => {
      const assignee = within(pane('Record')).getByText('Assignee');
      expect(assignee.nextElementSibling?.textContent).toBe(words);
    });
    expect(pane('Record')).toHaveTextContent('Late delivery');
    expect(pane('Record')).toHaveTextContent('CUS-0002');
    expect(pane('Record')).toHaveTextContent('ORD-91C0D4');
  });

  it('lists what the agent read, a failed lookup included', () => {
    show(
      snapshot(9, 'awaiting_user', {
        activity: numbered([
          ...lookup('1', 'getCase', true, 1),
          ...lookup('2', 'getShipmentEvents', true, 7),
          ...lookup('3', 'getOrder', false),
        ]),
      }),
    );

    const read = within(pane('Record')).getByRole('list', { name: 'What the agent read' });
    expect(
      within(read)
        .getAllByRole('listitem')
        .map(({ textContent }) => textContent),
    ).toEqual([
      'Case details1 row',
      'Shipment events7 rowsThe agent saw the first 5',
      'OrderNot read',
    ]);
  });

  it('marks the note that the customer’s words were cut, and no other note', () => {
    const [startedRead, finishedRead] = lookup('1', 'getCase', true, 1);
    if (startedRead === undefined || finishedRead?.type !== 'tool.finished') {
      throw new Error('No lookup');
    }
    const cut: ServerEvent = {
      ...finishedRead,
      payload: {
        ...finishedRead.payload,
        previewRows: 1,
        cutColumns: ['customerMessage', 'customerName'],
      },
    };
    show(snapshot(9, 'awaiting_user', { activity: numbered([startedRead, cut]) }));

    const read = within(pane('Record')).getByRole('list', { name: 'What the agent read' });
    expect(read).toHaveTextContent(
      "Case details1 rowThe customer's message was cut. The agent did not read all of it. Other long text was cut too",
    );
    const marked = read.querySelectorAll('.bg-mark');
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent(
      /^The customer's message was cut\. The agent did not read all of it$/,
    );
  });

  it('says that the model was not called when the data proves it', () => {
    show(
      snapshot(4, 'awaiting_user', {
        surface: VIEW,
        surfaceOrigin: 'template_model_off',
        activity: numbered([events.started, events.phase, said(MODEL_OFF), events.finished]),
      }),
    );

    expect(pane('Record')).toHaveTextContent('Nothing. The model was not called.');
  });

  it.each([
    ['with the order’s currency once the server compared it', refund(null), '50.00 EUR', false],
    ['without a currency otherwise', refund('exceeds_refundable'), '50.00', true],
    ['without a currency when nothing is proposed', NO_ACTIONS, '50.00', true],
  ])('shows the limits as money, %s', async (_case, actions, tier1, explained) => {
    server.actions = [200, actions];
    show(snapshot(0));

    await waitFor(() => {
      const role = within(pane('Record')).getByText('Tier 1 agent');
      expect(role.nextElementSibling?.textContent).toBe(tier1);
    });
    expect(within(pane('Record')).queryByText('Administrator')).toBeNull();
    const record = pane('Record').textContent;
    expect(record).toContain('Per order in total, with earlier refunds counted.');
    expect(record.includes('In the currency of the order.')).toBe(explained);
  });

  it('shows the shape of the limits while they load, and reads only them again after a failure', async () => {
    server.policies = [500, refused(500)];
    const user = show(snapshot(0));
    const record = within(pane('Record'));
    const heading = record.getByRole('heading', { name: 'Refund limits' });
    expect(heading.nextElementSibling).toHaveAttribute('aria-hidden', 'true');

    expect(await record.findByRole('alert')).toHaveTextContent(
      'The refund limits could not be loaded.',
    );
    server.policies = [200, POLICIES];
    await user.click(record.getByRole('button', { name: 'Try again' }));

    expect(await record.findByText('Tier 1 agent')).toBeInTheDocument();
    expect(record.queryByRole('alert')).toBeNull();
    expect(document.body).not.toHaveFocus();
  });

  it('shows no limits and no error to a role that may not read policies', async () => {
    server.policies = [403, refused(403)];
    show(snapshot(0));

    await within(pane('Record')).findByText('No action is proposed.');
    await act(async () => {
      await Promise.resolve();
    });
    expect(pane('Record')).not.toHaveTextContent(/limit|could not be loaded/i);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the activity pane', () => {
  const finished = (texts: readonly string[], messages: readonly Message[]) =>
    snapshot(20, 'awaiting_user', {
      messages: [...messages],
      activity: numbered([
        events.started,
        events.phase,
        ...lookup('1', 'getCase', true, 1),
        ...texts.map(said),
        events.finished,
      ]),
    });

  it('shows the reply once, and other notes apart', () => {
    show(
      finished(['Looking.', REPLY], [message('user', 'Why is it late?'), message('agent', REPLY)]),
    );

    expect(count(REPLY)).toBe(1);
    const notes = within(latest()).getByText('Notes while working').closest('details');
    expect(notes).not.toHaveAttribute('open');
    expect(notes).toHaveTextContent('Looking.');
    expect(notes).not.toHaveTextContent(REPLY);
    expect(latest()).toHaveTextContent('Why is it late?');
  });

  it('shows agent text without paired bold marks, and a question as it was typed', () => {
    const marked = 'Refund **6.00 USD** now, 5 * 3 and **open.';
    show(
      finished(
        ['**Looking** at it.', marked],
        [message('user', '**Why?**'), message('agent', marked)],
      ),
    );

    expect(count('Refund 6.00 USD now, 5 * 3 and **open.')).toBe(1);
    expect(within(latest()).getByText('Looking at it.')).toBeInTheDocument();
    expect(within(latest()).getByText('**Why?**')).toBeInTheDocument();
  });

  it('keeps a last note that is not the reply', () => {
    show(finished(['Something else.'], [message('agent', REPLY)]));

    expect(count(REPLY)).toBe(1);
    expect(within(latest()).getByText('Something else.')).toBeInTheDocument();
  });

  it('names the agent when the run called the model', () => {
    show(finished([MODEL_OFF], [message('agent', MODEL_OFF)]));

    expect(within(latest()).getByText('Agent')).toBeInTheDocument();
    expect(within(latest()).queryByText('CaseLens')).toBeNull();
  });

  it('names CaseLens, never the agent, when the model was not called', () => {
    show(
      snapshot(4, 'awaiting_user', {
        surface: VIEW,
        surfaceOrigin: 'template_model_off',
        messages: [message('agent', MODEL_OFF)],
        activity: numbered([events.started, events.phase, said(MODEL_OFF), events.finished]),
      }),
    );

    expect(within(latest()).getByText('CaseLens')).toBeInTheDocument();
    expect(within(latest()).queryByText('Agent')).toBeNull();
    expect(count(MODEL_OFF)).toBe(1);
  });

  it('claims no author it cannot prove, and never for an earlier run', async () => {
    const earlier = newId('run');
    const user = show(
      snapshot(3, 'awaiting_user', {
        messages: [
          message('user', 'First question', earlier),
          message('agent', 'First answer', earlier),
          message('user', 'Second question'),
          message('agent', 'Second answer'),
        ],
        activity: numbered([events.started, said('Second answer'), events.finished]),
      }),
    );

    expect(within(latest()).getByText('Reply')).toBeInTheDocument();
    expect(latest()).not.toHaveTextContent('First');
    const summary = within(pane('Activity')).getByText('Earlier runs');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    await user.click(summary);
    const [entry, ...others] = within(
      within(pane('Activity')).getByRole('list', { name: 'Earlier runs' }),
    ).getAllByRole('listitem');
    expect(others).toEqual([]);
    expect(entry).toHaveTextContent('First question');
    expect(entry).toHaveTextContent('Reply');
    expect(entry).not.toHaveTextContent('Agent');
  });

  it('keeps numbers and ids on one line in questions, replies and notes', () => {
    const earlier = newId('run');
    show(
      finished(
        ['Order ORD-1A was read.', 'See ORD-4D.'],
        [
          message('user', 'Where is ORD-2B?', earlier),
          message('agent', 'It is with ORD-3C.', earlier),
          message('user', 'Why is ORD-5E late?'),
          message('agent', 'See ORD-4D.'),
        ],
      ),
    );

    for (const token of ['ORD-1A', 'ORD-2B?', 'ORD-3C.', 'ORD-4D.', 'ORD-5E']) {
      expect(within(pane('Activity')).getByText(token)).toHaveClass('whitespace-nowrap');
    }
    expect(latest()).toHaveTextContent('Why is ORD-5E late?');
  });

  it('marks the current phase in words, and only while the run works', () => {
    show(snapshot(1, 'gathering', { activity: numbered([events.phase]) }));
    expect(screen.getByRole('list', { name: 'Phase list' })).toHaveTextContent(
      'Gathering case facts (now)',
    );

    act(() => {
      const [source] = FakeEventSource.instances;
      source?.open();
      source?.send(2, events.finished);
    });
    expect(screen.getByRole('list', { name: 'Phase list' })).not.toHaveTextContent('now');
  });

  it('says why a question cannot be sent, and keeps the focus and what is typed', async () => {
    const user = show(snapshot(0));
    const investigate = screen.getByRole('button', { name: 'Investigate' });
    expect(investigate).toHaveAttribute('aria-disabled', 'true');
    expect(investigate).toHaveAccessibleDescription('Type a question to start a run.');

    await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
    expect(investigate).not.toHaveAttribute('aria-disabled');
    investigate.focus();
    act(() => {
      server.snapshot = snapshot(1, 'gathering');
    });
    expect(investigate).toHaveFocus();
  });

  it('lets the next question be typed while a run works, but not sent', async () => {
    const user = show(snapshot(1, 'gathering'));
    const field = screen.getByLabelText('Question for the agent');
    await user.type(field, 'And then?');
    const investigate = screen.getByRole('button', { name: 'Investigate' });
    await user.click(investigate);

    expect(investigate).toHaveAccessibleDescription('A run is in progress.');
    expect(field).toHaveValue('And then?');
    expect(
      vi.mocked(fetch).mock.calls.filter(([request]) => (request as Request).method === 'POST'),
    ).toEqual([]);
  });

  it('shows no tool name, code or snake_case word outside the technical details', () => {
    show(
      snapshot(30, 'failed', {
        activity: numbered([
          events.started,
          events.phase,
          ...lookup('1', 'getCase', true, 1),
          ...lookup('2', 'searchPolicy', false),
          ...lookup('3', 'publishSurface', true),
          said('Looking.'),
          {
            type: 'run.error',
            payload: { runId, code: 'surface_invalid', message: 'The run could not finish.' },
          },
        ]),
        surface: VIEW,
        surfaceOrigin: 'template_view_failed',
      }),
    );

    const details = screen.getByText('Technical details').closest('details');
    expect(details).not.toHaveAttribute('open');
    expect(details).toHaveTextContent('searchPolicy · failed · tool_error');
    details?.remove();
    expect(document.body).toHaveTextContent('The case view was published.');
    expect(document.body.textContent).not.toMatch(
      /[a-z]+_[a-z]+|getCase|searchPolicy|publishSurface|run_/,
    );
  });
});

describe('the states of the case view', () => {
  const view = () => pane('Case view');

  it('no run yet', () => {
    show(snapshot(0));

    expect(view()).toHaveTextContent('No case view yet.');
    expect(view()).toHaveTextContent('Ask the agent a question to start.');
  });

  it('running without a view shows the shape of one, which moves only if a person accepts motion', () => {
    show(snapshot(1, 'composing'));

    expect(view()).toHaveTextContent(
      'The agent is building the case view. Nothing is shown until the server accepts it.',
    );
    const shape = within(view()).getByText(/^The agent is building/).nextElementSibling;
    expect(shape).toHaveAttribute('aria-hidden', 'true');
    expect(shape?.innerHTML).toContain('motion-safe:animate-skeleton');
    expect(shape?.innerHTML).not.toMatch(/(?<!motion-safe:)animate|transition/);
  });

  it('running with a view keeps it', () => {
    show(snapshot(1, 'composing', { surface: VIEW, surfaceOrigin: 'agent' }));

    expect(view()).toHaveTextContent('The agent is working on a new view.');
    expect(within(view()).getByRole('heading', { name: 'Evidence' })).toBeInTheDocument();
  });

  it('running after a view made without the model does not name the agent', () => {
    show(snapshot(1, 'gathering', { surface: VIEW, surfaceOrigin: 'template_model_off' }));

    expect(view()).toHaveTextContent('A new view is being made.');
    expect(view()).not.toHaveTextContent('The agent is');
  });

  it('interrupted updates are said once, in the header, and taken back', () => {
    show(snapshot(1, 'gathering'));
    const [source] = FakeEventSource.instances;
    const first = 'Updates paused';
    const connection = () => screen.getByRole('status', { name: 'Connection' });
    act(() => {
      source?.open();
    });
    expect(count(first)).toBe(0);
    act(() => {
      source?.drop();
    });
    expect(count(first)).toBe(1);
    expect(connection()).toHaveTextContent(
      /^Warning: Updates paused\. What you see may be out of date\.$/,
    );
    act(() => {
      source?.open();
    });
    expect(count(first)).toBe(1);
    act(() => {
      source?.send(2, events.text);
    });
    expect(count(first)).toBe(0);
    expect(connection()).toBeEmptyDOMElement();
  });

  it.each([
    ['failed', 'Failed', 'The run failed.', false],
    ['interrupted', 'Interrupted', 'The run was interrupted. You can retry it.', true],
  ] as const)('%s says why, with the view and its caption', (status, word, reason, retry) => {
    show(snapshot(1, status, { surface: VIEW, surfaceOrigin: 'agent' }));

    expect(screen.getByRole('status', { name: 'Run status' })).toHaveTextContent(word);
    expect(view()).toHaveTextContent(reason);
    expect(within(view()).queryByRole('button', { name: 'Retry run' }) !== null).toBe(retry);
    expect(within(view()).getByTestId('case-view-caption')).toBeInTheDocument();
    expect(within(view()).getByRole('heading', { name: 'Evidence' })).toBeInTheDocument();
  });

  it('cancelled keeps the view and its caption', () => {
    show(snapshot(1, 'cancelled', { surface: VIEW, surfaceOrigin: 'agent' }));

    expect(screen.getByRole('status', { name: 'Run status' })).toHaveTextContent('Cancelled');
    expect(within(view()).getByTestId('case-view-caption')).toBeInTheDocument();
  });
});

describe('when the action offers cannot be read (B87)', () => {
  const OFFERS: SessionActionsResponse = {
    surfaceRev: 0,
    offers: [
      {
        elementId: 'reply',
        actionId: 'sendReply',
        args: { body: 'Hello.' },
        summary: 'Send this email reply to the customer',
        requiredRole: null,
        blocked: null,
      },
    ],
    actions: [],
  };

  it('offers to try again, without a reload and without losing the draft', async () => {
    server.actions = [500, refused(500)];
    const user = show(snapshot(1, null, { surface: VIEW, surfaceOrigin: 'agent' }));
    const draft = within(pane('Case view')).getByRole('textbox');
    await user.type(draft, ' Edited');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'The server check could not be loaded, so nothing can be sent from the case view.',
    );
    expect(pane('Case view')).toHaveTextContent('This could not be loaded.');

    server.actions = [200, OFFERS];
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      await within(pane('Case view')).findByText('Send this email reply to the customer'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(pane('Case view')).getByRole('textbox')).toBe(draft);
    expect(draft).toHaveValue('Hello. Edited');
  });

  it('asks the server once for two fast clicks on "Try again"', async () => {
    server.actions = [500, refused(500)];
    show(snapshot(1, null, { surface: VIEW, surfaceOrigin: 'agent' }));
    const button = await screen.findByRole('button', { name: 'Try again' });
    const requests = vi.mocked(fetch);
    requests.mockClear();
    server.actions = [200, OFFERS];

    act(() => {
      button.click();
      button.click();
    });

    await within(pane('Case view')).findByText('Send this email reply to the customer');
    expect(
      requests.mock.calls.filter(([request]) => (request as Request).url.endsWith('/actions')),
    ).toHaveLength(1);
  });
});
