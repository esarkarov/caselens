import { newId, type Case, type LogEntry } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CARD_ELEMENT,
  CARD_TITLE,
  REASON,
  SUMMARY,
  approvedRefund,
  rejectedProposal,
  type FakeCase,
} from '../testing/fake-case';
import { CaseLog } from './case-log';

vi.mock('next/navigation', async () => (await import('../testing/fake-address')).fakeNavigation());

type Answer = readonly [status: number, body: unknown];

const refused = (status: number, code: string): Answer => [
  status,
  { error: { code, message: 'Internal detail', requestId: 'r' } },
];

let fake: FakeCase;
let server: Record<
  'case' | 'session' | 'log' | 'audit' | 'actions' | 'snapshot',
  (search: URLSearchParams) => Answer | Promise<Answer>
>;
const requested: string[] = [];

const logPage = (entries: readonly LogEntry[], nextAfter: number | null): Answer => [
  200,
  { entries, nextAfter },
];

const caseOf = ({ caseId }: FakeCase): Case => ({
  id: caseId,
  externalRef: 'HG-1006',
  type: 'damaged_item',
  status: 'closed',
  assigneeUserId: null,
  orderRef: 'ORD-91C0D4',
  customerRef: 'CUS-0002',
  subject: 'Lamp arrived with a cracked base',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});

const QUESTION = 'Can the customer of ORD-91C0D4 get a refund?';

const runOf = ({ entries }: FakeCase) => {
  const started = entries.find(({ event }) => event.type === 'run.started');
  if (started?.event.type !== 'run.started') throw new Error('The fake case has no run');
  return started.event.payload.runId;
};

const snapshotOf = (one: FakeCase): Answer => [
  200,
  {
    seq: one.entries.length,
    session: {
      id: one.sessionId,
      caseId: one.caseId,
      status: 'active',
      lastSeq: one.entries.length,
    },
    surface: null,
    messages: [
      {
        id: newId('message'),
        runId: runOf(one),
        role: 'user',
        content: QUESTION,
        createdAt: '2026-12-14T09:00:00.000Z',
      },
    ],
    run: null,
    activity: [],
  },
];

/** The same case with a second run after the first one and its decisions. */
function twoRuns(): FakeCase {
  const one = approvedRefund();
  const runId = newId('run');
  const later: LogEntry[] = [
    { type: 'run.started', payload: { runId } } as const,
    { type: 'run.finished', payload: { runId, status: 'completed' } } as const,
  ].map((event, index) => ({
    seq: one.entries.length + index + 1,
    createdAt: `2026-12-14T10:00:0${String(index)}.000Z`,
    event,
  }));
  return { ...one, entries: [...one.entries, ...later] };
}

const narrow = () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
};

let client: QueryClient;

function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CaseLog caseId={fake.caseId} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const stepList = () => screen.findByRole('list', { name: 'Steps' });
const currentStep = () => screen.getByRole('status', { name: 'Current step' });

describe('CaseLog', () => {
  beforeEach(() => {
    fake = approvedRefund();
    requested.length = 0;
    window.history.replaceState(null, '', '/');
    server = {
      snapshot: () => snapshotOf(fake),
      case: () => [200, caseOf(fake)],
      session: () => [
        200,
        {
          session: {
            id: fake.sessionId,
            caseId: fake.caseId,
            status: 'active',
            lastSeq: fake.entries.length,
          },
        },
      ],
      log: () => logPage(fake.entries, null),
      audit: () => [200, { items: fake.audit, nextCursor: null }],
      actions: () => [200, { surfaceRev: 2, offers: [], actions: fake.actions }],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        const { pathname, searchParams } = new URL(input.url);
        const path = pathname.replace('/api/v1', '');
        requested.push(`${input.method} ${path}`);
        const session = `/sessions/${fake.sessionId}`;
        const read = {
          [`/cases/${fake.caseId}`]: server.case,
          [`/cases/${fake.caseId}/session`]: server.session,
          [`${session}/log`]: server.log,
          [`${session}/audit`]: server.audit,
          [`${session}/actions`]: server.actions,
          [`${session}/snapshot`]: server.snapshot,
        }[path];
        if (!read) throw new TypeError(`Unexpected request: ${path}`);
        const [status, body] = await read(searchParams);
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists what happened in order: who, when and what', async () => {
    show();

    const items = within(await stepList()).getAllByRole('listitem');
    expect(items).toHaveLength(11);
    expect(items[0]).toHaveTextContent('Avery Tier1 (person)Started a run of the agent');
    expect(items[1]).toHaveTextContent('AgentStarted to gather facts');
    expect(items[3]).toHaveTextContent('SystemAnswered with the order, 1 row');
    expect(items[8]).toHaveTextContent(`Blair Tier2 (person)Approved: ${SUMMARY}`);
    for (const item of items) {
      expect(item.querySelector('time')).toHaveAttribute('datetime');
      expect(item.querySelector('time')).toHaveTextContent(
        /^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}:\d{2} UTC$/,
      );
    }
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Log and replay: HG-1006');
    expect(screen.getByText(/Status: Closed$/)).toBeInTheDocument();
  });

  it('shows the server’s words for an action, never the label the agent gave its card', async () => {
    show();

    const steps = await stepList();
    expect(steps).toHaveTextContent(`The server executed the request: ${SUMMARY}`);
    expect(steps).not.toHaveTextContent(CARD_ELEMENT);
    expect(steps).not.toHaveTextContent('Already approved by the manager');
    expect(steps).not.toHaveTextContent('The order was refunded');
  });

  it('replays the original proposal and then the rejection by a person', async () => {
    fake = rejectedProposal();
    const user = show();
    const steps = within(await stepList()).getAllByRole('button');

    await user.click(steps.at(-2) ?? document.body);
    expect(screen.getByRole('region', { name: CARD_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Decided by a person' })).toBeNull();

    await user.click(steps.at(-1) ?? document.body);
    expect(currentStep()).toHaveTextContent(`Rejected the proposal: ${SUMMARY}`);
    const card = screen.getByRole('group', { name: 'Decided by a person' });
    expect(card).toHaveTextContent('Rejected by Avery Tier1, 14 Dec 2026, 09:00 UTC');
    expect(within(card).getByText(REASON)).toBeInTheDocument();
    expect(card).not.toHaveTextContent('when you start the next run');
    expect(screen.queryByRole('region', { name: CARD_TITLE })).toBeNull();
  });

  it('quotes a note of the agent as the agent’s own words', async () => {
    show();

    const note = within(await stepList()).getByText('I have refunded the order.');
    expect(note.tagName).toBe('BLOCKQUOTE');
    expect(note.closest('figure')).toHaveTextContent(
      'Written by the agent, not checked by the server:',
    );
  });

  it('replays the case view and the decisions step by step with the keyboard', async () => {
    const user = show();
    await stepList();

    expect(currentStep()).toHaveTextContent('Step 1 of 11');
    expect(screen.getByText('There was no case view yet at this step.')).toBeInTheDocument();
    expect(screen.getByText('No action had been requested.')).toBeInTheDocument();

    const next = screen.getByRole('button', { name: 'Next step' });
    next.focus();
    for (let step = 1; step < 6; step += 1) await user.keyboard('{Enter}');
    expect(currentStep()).toHaveTextContent('Step 6 of 11: Agent. Published the case view');
    const view = screen.getByRole('group', { name: 'Case view at this step' });
    expect(within(view).getByText('The lamp arrived broken.')).toBeInTheDocument();
    await waitFor(() => {
      expect(view).toHaveTextContent(SUMMARY);
    });

    for (let step = 6; step < 11; step += 1) await user.keyboard('{Enter}');
    expect(currentStep()).toHaveTextContent('Step 11 of 11');
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('group', { name: 'Case view at this step' })).toHaveTextContent(
      `Done: ${SUMMARY}`,
    );
    const decisions = within(screen.getByRole('list', { name: 'Decisions so far' }));
    expect(decisions.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      `Avery Tier1 (person): Requested, and the server asked for approval: ${SUMMARY}`,
      `Blair Tier2 (person): Approved: ${SUMMARY}`,
      `Avery Tier1 (person): The server executed the request: ${SUMMARY}`,
    ]);

    await user.keyboard('{Enter}');
    expect(currentStep()).toHaveTextContent('Step 11 of 11');
  });

  it.each([
    [
      'agent',
      'Composed by the AI agent. The server checked its form, not its claims. It is read-only here.',
    ],
    ['template_model_off', 'Made by CaseLens from the case record. It is read-only here.'],
    ['template_view_failed', 'Made by CaseLens from the case record. It is read-only here.'],
    ['unknown', 'It is read-only here.'],
    [undefined, 'It is read-only here.'],
  ] as const)('captions a replayed view made by %s as the live page does', async (origin, text) => {
    fake = {
      ...fake,
      entries: fake.entries.map((entry) => {
        if (entry.event.type !== 'surface.snapshot') return entry;
        const { rev, surface } = entry.event.payload;
        return {
          ...entry,
          event: {
            type: 'surface.snapshot',
            payload: { rev, surface, ...(origin === undefined ? {} : { origin }) },
          },
        };
      }),
    };
    const user = show();
    await stepList();

    const next = screen.getByRole('button', { name: 'Next step' });
    for (let step = 1; step < 6; step += 1) await user.click(next);

    expect(screen.getByTestId('case-view-caption')).toHaveTextContent(text);
    if (origin !== 'agent') {
      expect(screen.getByTestId('case-view-caption')).not.toHaveTextContent(/agent/i);
    }
  });

  it('selects a step from the list and marks it without relying on color', async () => {
    const user = show();
    const step = await screen.findByRole('button', { name: 'Finished the run' });

    await user.click(step);

    expect(step).toHaveAttribute('aria-current', 'step');
    expect(screen.getAllByRole('button', { current: 'step' })).toEqual([step]);
    expect(currentStep()).toHaveTextContent('Step 7 of 11');
  });

  it('gives one reason in a replay, and no error for an effect nobody knows', async () => {
    server.actions = () => [200, { surfaceRev: 2, offers: [], actions: [] }];
    const user = show();
    await user.click(await screen.findByRole('button', { name: /^Published the case view/ }));
    const region = screen.getByRole('group', { name: 'Case view at this step' });
    await waitFor(() => {
      expect(region).not.toHaveTextContent('Loading');
    });
    expect(within(region).getByRole('button', { name: 'Approve' })).toBeDisabled();

    const reason = 'Read-only replay. You see the case view as it was. Nothing here can be sent.';
    expect(screen.getAllByText(reason)).toHaveLength(1);
    expect(region).toHaveAccessibleDescription(reason);
    expect(region).not.toHaveTextContent(/unavailable|gave no effect|stays disabled/);
  });

  it('cannot send anything from a replayed view', async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /^Published the case view/ }));
    const view = within(screen.getByRole('group', { name: 'Case view at this step' }));

    const approve = await view.findByRole('button', { name: `Approve ${SUMMARY}` });
    expect(approve).toBeDisabled();
    await user.click(approve);
    await user.click(view.getByRole('button', { name: 'Reject' }));

    expect(view.queryByText(/Wait for the answer|Nothing is done until/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(requested.filter((one) => one.startsWith('POST'))).toEqual([
      `POST /cases/${fake.caseId}/session`,
    ]);
  });

  it('leaves no control of a replayed view that works', async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: /^Published the case view/ }));
    const view = within(screen.getByRole('group', { name: 'Case view at this step' }));
    await view.findByRole('button', { name: `Approve ${SUMMARY}` });

    const controls = ['button', 'textbox', 'combobox', 'checkbox', 'link'].flatMap((role) =>
      view.queryAllByRole(role),
    );
    expect(controls.length).toBeGreaterThan(1);
    for (const control of controls) expect(control).toBeDisabled();
  });

  it('puts the steps under their run, with its question and result, the newest open', async () => {
    fake = twoRuns();
    const user = show();
    const newest = await screen.findByRole('region', { name: 'Run 2' });
    const first = screen.getByRole('region', { name: 'Run 1' });

    expect(first).toHaveTextContent(QUESTION);
    expect(first).toHaveTextContent('Ready for a person to review');
    expect(within(first).getByRole('button', { name: 'Run 1' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(within(first).queryByRole('list')).toBeNull();
    expect(newest).toHaveTextContent('Its question was not found.');
    expect(newest).toHaveTextContent('Completed');
    expect(within(newest).getByRole('list', { name: 'Steps, Run 2' })).toBeInTheDocument();
    expect(currentStep()).toHaveTextContent('Step 12 of 13');

    await user.click(within(first).getByRole('button', { name: 'Run 1' }));
    expect(
      within(within(first).getByRole('list', { name: 'Steps, Run 1' })).getAllByRole('listitem'),
    ).toHaveLength(11);
  });

  it('still replays when the questions cannot be read, and says so', async () => {
    server.snapshot = () => refused(500, 'internal_error');
    show();

    expect(await stepList()).toBeInTheDocument();
    expect(screen.getByText('Its question could not be loaded.')).toBeInTheDocument();
  });

  it('jumps between what people decided, and says why it cannot at both ends', async () => {
    fake = twoRuns();
    const user = show();
    const previous = await screen.findByRole('button', { name: 'Previous decision' });
    const next = screen.getByRole('button', { name: 'Next decision' });

    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(next).toHaveAccessibleDescription('No person decided anything later.');
    expect(previous.nextElementSibling).toBe(next);
    expect(next.parentElement).toHaveTextContent(/^Previous decisionNext decision$/);
    await user.click(next);
    expect(currentStep()).toHaveTextContent('Step 12 of 13');

    await user.click(previous);
    expect(currentStep()).toHaveTextContent(`Blair Tier2 (person). Approved: ${SUMMARY}`);
    expect(screen.getByRole('button', { name: 'Run 1' })).toHaveAttribute('aria-expanded', 'true');
    await user.click(previous);
    expect(currentStep()).toHaveTextContent('Requested, and the server asked for approval');
    expect(previous).toHaveFocus();
    expect(previous).toHaveAccessibleDescription('No person decided anything earlier.');
    expect(previous.nextElementSibling).toBe(next);

    await user.click(next);
    expect(currentStep()).toHaveTextContent('Approved');
  });

  it('keeps the chosen step in the address, so a reload and Back find it again', async () => {
    const user = show();
    await user.click(await screen.findByRole('button', { name: 'Finished the run' }));
    expect(window.location.search).toBe('?step=event-7');
    await user.click(screen.getByRole('button', { name: 'Next step' }));
    expect(currentStep()).toHaveTextContent('Step 8 of 11');

    window.history.back();
    await waitFor(() => {
      expect(currentStep()).toHaveTextContent('Step 7 of 11');
    });

    cleanup();
    show();
    await stepList();
    expect(currentStep()).toHaveTextContent('Step 7 of 11');
  });

  it('says so when the step in the address is not in the log', async () => {
    window.history.replaceState(null, '', '?step=event-99');
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The step in the address is not in this log, so another step is shown.',
    );
    expect(currentStep()).toHaveTextContent('Step 1 of 11');
  });

  it('shows the steps and the view as two tabs on a phone, and opens the view', async () => {
    narrow();
    const user = show();
    const steps = await screen.findByRole('tab', { name: 'Steps' });
    expect(steps).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tabpanel', { name: 'View' })).toBeNull();
    expect(screen.getByText(/^Read-only replay\./)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Finished the run' }));

    expect(screen.getByRole('tabpanel', { name: 'View' })).toBeInTheDocument();
    expect(screen.queryByRole('tabpanel', { name: 'Steps' })).toBeNull();
    expect(currentStep()).toHaveTextContent('Step 7 of 11');
    expect(currentStep()).toHaveFocus();
    expect(screen.getByText(/^Read-only replay\./)).toBeVisible();
  });

  it('says that a view cannot be rebuilt when a change is missing', async () => {
    const [first, ...rest] = fake.entries.filter(({ event }) => event.type !== 'surface.snapshot');
    if (!first) throw new Error('The fake case is empty');
    server.log = () => logPage([first, ...rest], null);
    const user = show();

    await user.click(await screen.findByRole('button', { name: /^Marked the card as settled/ }));

    expect(screen.getByText(/cannot be rebuilt/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Event 6 of the log/ })).toBeInTheDocument();
  });

  it('loads the rest of the log on request and says when it is whole', async () => {
    const after: (string | null)[] = [];
    server.log = (search) => {
      after.push(search.get('after'));
      return search.get('after') === '0'
        ? logPage(fake.entries.slice(0, 4), 4)
        : logPage(fake.entries.slice(4), null);
    };
    const user = show();
    expect(within(await stepList()).getAllByRole('listitem')).toHaveLength(4);
    const log = screen.getByRole('status', { name: 'Log' });
    expect(log).toHaveTextContent('The log goes on.');

    await user.click(screen.getByRole('button', { name: 'Load more of the log' }));

    await waitFor(() => {
      expect(log).toHaveFocus();
    });
    expect(log).toHaveTextContent('The whole log is loaded.');
    expect(within(await stepList()).getAllByRole('listitem')).toHaveLength(11);
    expect(screen.queryByRole('button', { name: 'Load more of the log' })).toBeNull();
    expect(after).toEqual(['0', '4']);
  });

  it('keeps what is loaded when the next part fails', async () => {
    server.log = (search) =>
      search.get('after') === '0'
        ? logPage(fake.entries.slice(0, 4), 4)
        : refused(500, 'internal_error');
    const user = show();
    await user.click(await screen.findByRole('button', { name: 'Load more of the log' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The next part of the log could not be loaded.',
    );
    expect(within(await stepList()).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Load more of the log' })).toBeInTheDocument();
  });

  it('lists the audit entries of the case, read to the last page', async () => {
    server.audit = (search) =>
      search.get('cursor') === null
        ? [200, { items: fake.audit.slice(0, 2), nextCursor: 'next' }]
        : [200, { items: fake.audit.slice(2), nextCursor: null }];
    show();

    const table = await screen.findByRole('table', { name: 'Audit entries of this case' });
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent),
    ).toEqual([
      'Action executed',
      'Approval granted',
      'Approval requested',
      'Run ended',
      'Run started',
    ]);
    const asked = within(table).getByRole('row', { name: /Approval requested/ });
    expect(asked).toHaveTextContent('Needed approval by: Tier 2 agent');
    expect(asked).toHaveTextContent('Limits at that time: Tier 1 agent 50.00; Tier 2 agent 500.00');
  });

  it('says when nothing has happened yet', async () => {
    server.log = () => logPage([], null);
    server.audit = () => [200, { items: [], nextCursor: null }];
    server.actions = () => [200, { surfaceRev: null, offers: [], actions: [] }];
    show();

    expect(await screen.findByText('Nothing has happened in this case yet.')).toBeInTheDocument();
    expect(screen.getByText('No audit entry was written for this case.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Steps' })).toBeNull();
  });

  it('shows that it is loading, then the log', async () => {
    show();

    expect(screen.getByText('Loading the case…')).toBeInTheDocument();
    expect(await stepList()).toBeInTheDocument();
  });

  it.each([
    [403, 'forbidden', 'The log of a case is not available for your role.'],
    [404, 'not_found', 'This case does not exist, or you cannot see it.'],
    [401, 'unauthenticated', 'You are signed out.'],
    [500, 'internal_error', 'The case could not be loaded.'],
  ])('explains a %i on the case and asks for nothing else', async (status, code, text) => {
    server.case = () => refused(status, code);
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(requested).toEqual([`GET /cases/${fake.caseId}`]);
    expect(screen.queryByText('Nothing has happened in this case yet.')).toBeNull();
  });

  it.each([
    ['log', 403, 'not available for your role'],
    ['log', 500, 'The log could not be loaded.'],
    ['audit', 404, 'you cannot see it'],
    ['audit', 500, 'The log could not be loaded.'],
  ] as const)('never shows a failed %s read (%i) as an empty log', async (read, status, text) => {
    server[read] = () => refused(status, 'forbidden');
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText('Nothing has happened in this case yet.')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Steps' })).toBeNull();
  });

  it('still shows the log when the summaries cannot be read, and says so', async () => {
    server.actions = () => refused(500, 'internal_error');
    show();

    expect(await stepList()).toHaveTextContent('The server executed the request: Refund');
    expect(screen.getByRole('alert')).toHaveTextContent('named by their kind only');
  });

  it('reads only the summaries again when asked, and keeps the log meanwhile', async () => {
    const { actions } = server;
    server.actions = () => refused(500, 'internal_error');
    const user = show();
    const list = await stepList();
    const answer = Promise.withResolvers<undefined>();
    server.actions = async (search) => {
      await answer.promise;
      return actions(search);
    };
    requested.length = 0;

    await user.dblClick(screen.getByRole('button', { name: 'Try again' }));

    expect(screen.getByRole('button', { name: 'Trying again…' })).toHaveFocus();
    expect(list).toBeInTheDocument();
    answer.resolve(undefined);
    await waitFor(() => {
      expect(screen.queryByText(/named by their kind only/)).toBeNull();
    });
    expect(list).toBeInTheDocument();
    expect(requested).toEqual([`GET /sessions/${fake.sessionId}/actions`]);
  });

  it('keeps the log when a later read fails, and reads only that again', async () => {
    const { audit } = server;
    const user = show();
    const list = await stepList();
    server.audit = () => refused(500, 'internal_error');
    await act(() => client.invalidateQueries());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Warning: The log could not be refreshed, so this page may be out of date.',
    );
    expect(list).toBeInTheDocument();
    server.audit = audit;
    requested.length = 0;

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(requested).toEqual([`GET /sessions/${fake.sessionId}/audit`]);
  });

  it('announces that the case and then the log are loading', async () => {
    server.log = () => new Promise(() => undefined);
    show();

    expect(screen.getByRole('status')).toHaveTextContent('Loading the case…');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Loading the log…');
    });
  });

  it('shows still bars, which a screen reader does not hear, for the case and for the log', async () => {
    server.log = () => new Promise(() => undefined);
    show();

    const bars = () => screen.getByRole('status').nextElementSibling;
    const belowTitle = () => screen.getByRole('heading', { level: 1 }).nextElementSibling;
    expect(bars()).toHaveAttribute('aria-hidden', 'true');
    expect(belowTitle()).toHaveAttribute('aria-hidden', 'true');
    await screen.findByText('Loading the log…');
    expect(bars()).toHaveAttribute('aria-hidden', 'true');
    expect(belowTitle()).toHaveTextContent('Status:');
  });

  describe('after a failed first load', () => {
    const again = () => screen.findByRole('button', { name: 'Try again' });
    const title = () => screen.getByRole('heading', { level: 1 });
    const pathOf = {
      log: () => `GET /sessions/${fake.sessionId}/log`,
      audit: () => `GET /sessions/${fake.sessionId}/audit`,
    };

    it.each(['log', 'audit'] as const)(
      'reads only the %s again when only that failed, and names the result',
      async (read) => {
        const works = server[read];
        server[read] = () => refused(500, 'internal_error');
        const user = show();
        const button = await again();
        let answer: () => void = () => undefined;
        server[read] = (search) =>
          new Promise((resolve) => {
            answer = () => {
              resolve(works(search));
            };
          });
        requested.length = 0;

        await user.click(button);

        const loading = await screen.findByText('Loading the log…');
        expect(loading).toHaveAttribute('role', 'status');
        expect(loading.parentElement).toHaveFocus();
        expect(requested).toEqual([pathOf[read]()]);
        answer();

        expect(await stepList()).toBeInTheDocument();
        await waitFor(() => {
          expect(title()).toHaveFocus();
        });
        expect(screen.queryByRole('alert')).toBeNull();
      },
    );

    it('reads the log and the audit entries again when both failed', async () => {
      const { log, audit } = server;
      server.log = () => refused(500, 'internal_error');
      server.audit = () => refused(500, 'internal_error');
      const user = show();
      await waitFor(() => {
        expect(requested).toContain(pathOf.audit());
      });
      const button = await again();
      Object.assign(server, { log, audit });
      requested.length = 0;

      await user.click(button);

      expect(await stepList()).toBeInTheDocument();
      expect([...requested].sort()).toEqual([pathOf.audit(), pathOf.log()]);
    });

    it.each(['case', 'session'] as const)('goes on after a second read of the %s', async (read) => {
      const works = server[read];
      server[read] = () => refused(500, 'internal_error');
      const user = show();
      const button = await again();
      server[read] = works;
      requested.length = 0;

      await user.click(button);

      expect(await stepList()).toBeInTheDocument();
      expect(title()).toHaveFocus();
      expect(requested.filter((one) => one === `GET /cases/${fake.caseId}`)).toHaveLength(
        read === 'case' ? 1 : 0,
      );
    });

    it('says so again after a second failure, and the button is the next stop', async () => {
      server.log = () => refused(500, 'internal_error');
      const user = show();
      await user.click(await again());

      await waitFor(() => {
        expect(requested.filter((one) => one === pathOf.log())).toHaveLength(2);
      });
      const button = await again();
      expect(title()).not.toHaveFocus();
      expect(document.body).not.toHaveFocus();
      await user.tab();
      expect(button).toHaveFocus();
    });

    it.each([
      [400, 'validation_failed'],
      [401, 'unauthenticated'],
      [403, 'forbidden'],
      [404, 'not_found'],
    ])('offers no second try after a %i', async (status, code) => {
      server.case = () => refused(status, code);
      show();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
  });
});
