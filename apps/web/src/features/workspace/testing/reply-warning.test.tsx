import {
  newId,
  type ActionOffer,
  type ActionRecord,
  type LogEntry,
  type ServerEvent,
  type SessionActionsResponse,
  type SessionSnapshot,
  type Surface,
} from '@caselens/contracts';
import { createSurfaceStore, SurfaceRenderer, type RendererHost } from '@caselens/renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StoredRejectionsContext, actionKeys, caseViewRegistry } from '@/entities/session';

import { Investigation } from '../components/investigation';
import { FakeEventSource, caseRecord, sessionId, snapshot } from './fake-event-source';

const WARNING =
  'Check the reply in this view before you send it. It was written before this decision and may still promise this action.';
const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 600, currency: 'USD' },
} as const;
const REPLY = {
  actionId: 'sendReply',
  args: { body: 'We are refunding the shipping fee, 6.00 USD.' },
} as const;
const REFUND_SUMMARY = 'Refund 6.00 USD on order HG-1002';
const REPLY_SUMMARY = 'Send this email reply to the customer';
const REASON = 'The photos show an older crack.';
const DECIDED_AT = '2026-12-11T09:05:00.000Z';
const DECLINED = `Proposal rejected by Tess Tier on 11 December 2026, 09:05 UTC: ${REFUND_SUMMARY}. Reason: ${REASON}`;

const refundCard = {
  id: 'refund',
  type: 'ApprovalCard',
  v: 1,
  props: { title: 'Refund the shipping fee', rationale: 'It was late.', action: REFUND },
};
const declinedCard = { id: 'refund', type: 'Text', v: 1, props: { text: DECLINED } };
const replyDraft = {
  id: 'reply',
  type: 'DraftEditor',
  v: 1,
  props: { title: 'Reply', channel: 'email', action: REPLY },
};

const view = (rev: number, card: Surface['elements'][string], warned = false): Surface => ({
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev,
  root: 'root',
  elements: {
    root: {
      id: 'root',
      type: 'Stack',
      v: 1,
      props: {},
      children: [...(warned ? ['holiday'] : []), 'refund', 'reply'],
    },
    refund: card,
    reply: replyDraft,
    ...(warned
      ? {
          holiday: {
            id: 'holiday',
            type: 'Text',
            v: 1,
            props: { text: 'A public holiday.', tone: 'warning' },
          },
        }
      : {}),
  },
  state: {},
});

const offer = (elementId: string, blocked: ActionOffer['blocked'] = null): ActionOffer =>
  elementId === 'reply'
    ? {
        elementId,
        actionId: REPLY.actionId,
        args: { ...REPLY.args },
        summary: REPLY_SUMMARY,
        requiredRole: null,
        blocked,
      }
    : { elementId, ...REFUND, summary: REFUND_SUMMARY, requiredRole: 'tier2', blocked };

const record = (patch: Partial<ActionRecord> = {}): ActionRecord => ({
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
  decisionReason: null,
  approval: null,
  ...patch,
});

const requested = (status: 'pending' | 'rejected' | 'expired'): ActionRecord =>
  record({
    status: status === 'pending' ? 'pending_approval' : status,
    approval: {
      id: newId('approval'),
      requiredRole: 'tier2',
      status,
      expiresAt: '2026-12-12T09:05:00.000Z',
      decidedBy:
        status === 'rejected'
          ? { userId: globalThis.crypto.randomUUID(), name: 'Mona Manager' }
          : null,
      decidedAt: status === 'rejected' ? '2026-12-11T10:00:00.000Z' : null,
      reason: status === 'rejected' ? 'No.' : null,
    },
  });

const published = (rev: number, surface: Surface): ServerEvent => ({
  type: 'surface.snapshot',
  payload: { rev, surface },
});
const patched = (rev: number, element: Surface['elements'][string]): ServerEvent => ({
  type: 'surface.patch',
  payload: {
    rev,
    patch: { surfaceId: 'case-view', baseRev: rev - 1, ops: [{ op: 'upsert', element }] },
  },
});
const settled = (action: ActionRecord): ServerEvent => ({
  type: 'approval.updated',
  payload: {
    approvalId: action.approval?.id ?? newId('approval'),
    actionRecordId: action.id,
    status: action.approval?.status ?? 'rejected',
  },
});
const logOf = (...events: ServerEvent[]): LogEntry[] =>
  events.map((event, index) => ({ seq: index + 1, event, createdAt: DECIDED_AT }));

const server: {
  snapshot: SessionSnapshot;
  actions: SessionActionsResponse;
  log: LogEntry[] | null;
  pageSize: number;
  logReads: number;
  sent: string[];
} = {
  snapshot: snapshot(0),
  actions: { surfaceRev: null, offers: [], actions: [] },
  log: [],
  pageSize: 200,
  logReads: 0,
  sent: [],
};

const rejectedHere = () => {
  const surface = view(2, declinedCard);
  server.snapshot = snapshot(2, null, { surface });
  server.actions = {
    surfaceRev: 2,
    offers: [offer('reply')],
    actions: [record({ decisionReason: REASON })],
  };
  server.log = logOf(published(1, view(1, refundCard)), patched(2, declinedCard));
};

const requestedHere = (action: ActionRecord) => {
  const surface = view(1, refundCard);
  server.snapshot = snapshot(2, null, { surface });
  server.actions = {
    surfaceRev: 1,
    offers: [
      offer('refund', action.status === 'pending_approval' ? 'already_requested' : null),
      offer('reply'),
    ],
    actions: [action],
  };
  server.log = logOf(published(1, surface), settled(action));
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Investigation sessionId={sessionId} snapshot={server.snapshot} caseRecord={caseRecord} />
    </QueryClientProvider>,
  );
  return client;
}

const line = () => screen.findByTestId('reading-line');
/** Everything the page reads has arrived, so that a missing warning means something. */
const settledPage = async (client: QueryClient) => {
  await screen.findByRole('region', { name: 'Reply' });
  await waitFor(() => {
    expect(client.isFetching()).toBe(0);
  });
};

beforeEach(() => {
  server.pageSize = 200;
  server.logReads = 0;
  server.sent = [];
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const { pathname, searchParams } = new URL(request.url);
      if (request.method === 'POST') {
        server.sent.push(pathname);
        server.actions = {
          ...server.actions,
          offers: [offer('reply', 'already_requested')],
        };
      }
      let body: unknown = server.snapshot;
      let status = 200;
      if (pathname.endsWith('/actions')) {
        body =
          request.method === 'POST'
            ? { action: record({ elementId: 'reply', ...REPLY, status: 'executed' }) }
            : server.actions;
      } else if (pathname.endsWith('/log')) {
        server.logReads += 1;
        const after = Number(searchParams.get('after'));
        const rest = (server.log ?? []).filter(({ seq }) => seq > after);
        const entries = rest.slice(0, server.pageSize);
        body = {
          entries,
          nextAfter: rest.length > entries.length ? (entries.at(-1)?.seq ?? null) : null,
        };
        if (server.log === null) status = 503;
      }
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

describe('a reply that was written before a rejection', () => {
  it('is doubted on the rejected card, with the marker, and counted in "Read first"', async () => {
    rejectedHere();
    const client = mount();

    const card = await screen.findByRole('group', { name: 'Decided by a person' });
    expect((await within(card).findByText(WARNING)).tagName).toBe('MARK');
    expect(await line()).toHaveTextContent(`Read first: 1 warning. Then decide: ${REPLY_SUMMARY}`);
    await settledPage(client);
    expect(screen.getAllByText(WARNING)).toHaveLength(1);
  });

  it('counts beside the warnings of the agent and is reached from the line', async () => {
    const user = userEvent.setup();
    rejectedHere();
    server.snapshot = { ...server.snapshot, surface: view(2, declinedCard, true) };
    mount();

    expect(await line()).toHaveTextContent('Read first: 2 warnings.');
    await user.click(within(await line()).getByRole('link', { name: '2 warnings' }));
    expect(document.getElementById('passage-holiday')).toHaveFocus();
  });

  it('never blocks sending, and is gone once the reply was sent', async () => {
    const user = userEvent.setup();
    rejectedHere();
    mount();
    await screen.findByText(WARNING);

    const send = screen.getByRole('button', { name: 'Send reply…' });
    await waitFor(() => {
      expect(send).not.toHaveAttribute('aria-disabled');
    });
    await user.click(send);
    await user.click(screen.getByRole('button', { name: 'Send reply' }));

    expect(server.sent.filter((path) => path.endsWith('/actions'))).toHaveLength(1);
    await waitFor(() => {
      expect(screen.queryByText(WARNING)).toBeNull();
    });
  });

  it('is not doubted when it can no longer be sent', async () => {
    rejectedHere();
    server.actions = { ...server.actions, offers: [offer('reply', 'already_requested')] };
    await settledPage(mount());

    expect(screen.getByRole('group', { name: 'Decided by a person' })).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('is not doubted once a run has written it again', async () => {
    rejectedHere();
    server.log = logOf(
      published(1, view(1, refundCard)),
      patched(2, declinedCard),
      patched(3, replyDraft),
    );
    mount();

    await screen.findByRole('group', { name: 'Decided by a person' });
    await waitFor(() => {
      expect(screen.queryByText(WARNING)).toBeNull();
    });
  });

  it('is still doubted when the log cannot be read', async () => {
    rejectedHere();
    server.log = null;
    const client = mount();
    await waitFor(() => {
      expect(server.logReads).toBeGreaterThan(0);
    });
    await settledPage(client);

    expect(screen.getByText(WARNING)).toBeInTheDocument();
  });

  it('goes away when a new run publishes a new view', async () => {
    rejectedHere();
    server.snapshot = snapshot(2, 'gathering', { surface: view(2, declinedCard) });
    const client = mount();
    await screen.findByText(WARNING);

    const next = view(3, refundCard);
    server.log = logOf(
      published(1, view(1, refundCard)),
      patched(2, declinedCard),
      published(3, next),
    );
    server.actions = {
      ...server.actions,
      surfaceRev: 3,
      offers: [offer('refund'), offer('reply')],
    };
    act(() => {
      FakeEventSource.instances[0]?.open();
      FakeEventSource.instances[0]?.send(3, published(3, next));
    });
    await act(() => client.invalidateQueries({ queryKey: actionKeys.session(sessionId) }));
    await settledPage(client);

    expect(screen.getByRole('region', { name: 'Refund the shipping fee' })).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).toBeNull();
    expect(await line()).toHaveTextContent(`Decide: ${REFUND_SUMMARY}, ${REPLY_SUMMARY}`);
  });
});

describe('a request from this view that came to nothing', () => {
  it.each(['rejected', 'expired'] as const)('doubts the reply when it was %s', async (status) => {
    requestedHere(requested(status));
    mount();

    const warning = await screen.findByText(WARNING);
    expect(document.getElementById('passage-refund')).toContainElement(warning);
    expect(await line()).toHaveTextContent('Read first: 1 warning.');
  });

  it('shows the warning when the approver decides while the page is open', async () => {
    const waiting = requested('pending');
    requestedHere(waiting);
    const client = mount();
    await settledPage(client);
    expect(screen.queryByText(WARNING)).toBeNull();

    const { approval } = requested('rejected');
    requestedHere({ ...waiting, status: 'rejected', approval });
    await act(() => client.invalidateQueries({ queryKey: actionKeys.session(sessionId) }));

    expect(await screen.findByText(WARNING)).toBeInTheDocument();
  });

  it('is found on a later page of the log', async () => {
    requestedHere(requested('rejected'));
    server.pageSize = 1;
    mount();

    expect(await screen.findByText(WARNING)).toBeInTheDocument();
  });

  it.each([
    [
      'of an earlier view',
      (action: ActionRecord) => logOf(settled(action), published(1, view(1, refundCard))),
    ],
    ['when the log cannot be read', () => null],
  ])('says nothing %s', async (_, log) => {
    const action = requested('rejected');
    requestedHere(action);
    server.log = log(action);
    const client = mount();
    await waitFor(() => {
      expect(server.logReads).toBeGreaterThan(0);
    });
    await settledPage(client);

    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('says nothing once the same action was requested again', async () => {
    const earlier = requested('rejected');
    requestedHere(earlier);
    server.actions = {
      ...server.actions,
      offers: [offer('refund', 'already_requested'), offer('reply')],
      actions: [requested('pending'), earlier],
    };
    await settledPage(mount());

    expect(screen.queryByText(WARNING)).toBeNull();
  });
});

it('the replay shows the rejection without the warning', () => {
  const host: RendererHost = {
    dispatch: () => undefined,
    describeAction: () => Promise.resolve(REPLY_SUMMARY),
    loadDatasetPage: () => Promise.reject(new Error('unused')),
    resolvePolicyClause: () => Promise.resolve(null),
    allowedLinkHosts: new Set(),
    onUnsupported: () => undefined,
  };
  const records = [record({ decisionReason: REASON })];
  render(
    <StoredRejectionsContext value={{ records, loading: false, awaitsNextRun: () => false }}>
      <SurfaceRenderer
        store={createSurfaceStore(view(2, declinedCard))}
        host={host}
        registry={caseViewRegistry}
      />
    </StoredRejectionsContext>,
  );

  expect(screen.getByRole('group', { name: 'Decided by a person' })).toBeInTheDocument();
  expect(screen.queryByText(WARNING)).toBeNull();
});
