import {
  ApprovalDecisionRequest,
  newId,
  type ActionRecord,
  type ApprovalItem,
  type Case,
  type ListApprovalsResponse,
} from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POLL_INTERVAL_MS } from '../queries';
import { ApprovalQueue } from './approval-queue';

type Answer = readonly [number, unknown];
type Approval = NonNullable<ActionRecord['approval']>;

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly search: string;
  readonly body: unknown;
}

const HOUR_MS = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString();

const SMALL = 'Refund 57.00 USD on order ORD-91C0D4';
const LARGE = 'Refund 410.50 EUR on order ORD-77AA10';

function request(
  summary: string | null,
  args: ActionRecord['args'],
  patch: { action?: Partial<ActionRecord>; approval?: Partial<Approval>; caseRef?: string } = {},
): ApprovalItem {
  return {
    caseId: newId('case'),
    caseRef: patch.caseRef ?? 'HG-1002',
    action: {
      id: newId('actionRecord'),
      sessionId: newId('session'),
      elementId: 'refund',
      actionId: 'issueRefund',
      args,
      status: 'pending_approval',
      summary,
      requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Avery Tier1' },
      createdAt: '2026-12-14T09:30:00.000Z',
      executedAt: null,
      denialReason: null,
      decisionReason: null,
      approval: {
        id: newId('approval'),
        requiredRole: 'tier2',
        status: 'pending',
        expiresAt: inHours(20),
        decidedBy: null,
        decidedAt: null,
        reason: null,
        ...patch.approval,
      },
      ...patch.action,
    },
  };
}

const small = (patch?: Parameters<typeof request>[2]) =>
  request(SMALL, { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' }, patch);
const large = () =>
  request(
    LARGE,
    { orderId: 'ORD-77AA10', amountMinor: 41_050, currency: 'EUR' },
    { caseRef: 'HG-1005' },
  );

const approvalOf = (item: ApprovalItem): Approval => {
  if (item.action.approval === null) throw new Error('The request has no approval');
  return item.action.approval;
};

const page = (...items: ApprovalItem[]): ListApprovalsResponse => ({ items, nextCursor: null });

const recorded = (
  item: ApprovalItem,
  status: ActionRecord['status'],
  patch: Partial<ActionRecord> = {},
): Answer => [status === 'executing' ? 202 : 200, { action: { ...item.action, status, ...patch } }];

const refused = (status: number, code: string, message = 'Refused'): Answer => [
  status,
  { error: { code, message, requestId: 'r' } },
];

const caseOf = (item: ApprovalItem, status: Case['status']): Case => ({
  id: item.caseId,
  externalRef: item.caseRef,
  type: 'damaged_item',
  status,
  assigneeUserId: null,
  orderRef: 'ORD-91C0D4',
  customerRef: 'CUS-0002',
  subject: 'Lamp arrived with a cracked base',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});

const sent: Sent[] = [];
const server: {
  queue: () => Answer | Promise<Answer>;
  decision: () => Answer | Promise<Answer>;
  session: () => Answer;
  case: () => Answer;
} = {
  queue: () => [200, page()],
  decision: () => [500, {}],
  session: () => [500, {}],
  case: () => [500, {}],
};

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ApprovalQueue />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const reads = () => sent.filter((one) => one.path === '/api/v1/approvals');
const decisions = () => sent.filter((one) => one.method === 'POST');
const result = () => screen.getByRole('status', { name: 'Decision result' });
const dialog = () => screen.getByRole('dialog');
const heading = () => screen.getByRole('heading', { name: 'Waiting for a decision' });
const approveButton = (summary = SMALL) =>
  screen.findByRole('button', { name: `Approve: ${summary}` });
const rejectButton = (summary = SMALL) =>
  screen.findByRole('button', { name: `Reject: ${summary}` });

async function announced(text: string) {
  await waitFor(() => {
    expect(result()).toHaveTextContent(text);
  });
}

async function approve(user: ReturnType<typeof userEvent.setup>, summary = SMALL) {
  await user.click(await approveButton(summary));
  await user.click(within(dialog()).getByRole('button', { name: 'Approve request' }));
}

describe('ApprovalQueue', () => {
  beforeEach(() => {
    sent.length = 0;
    server.queue = () => [200, page()];
    server.decision = () => [500, {}];
    server.session = () => [500, {}];
    server.case = () => [500, {}];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        const text = await input.text();
        const { pathname, search } = new URL(input.url);
        sent.push({
          method: input.method,
          path: pathname,
          search,
          body: text === '' ? null : (JSON.parse(text) as unknown),
        });
        const answer =
          input.method === 'POST'
            ? server.decision()
            : pathname === '/api/v1/approvals'
              ? server.queue()
              : pathname.startsWith('/api/v1/sessions/')
                ? server.session()
                : server.case();
        const [status, body] = await answer;
        return new Response(JSON.stringify(body), {
          status,
          headers: {
            'content-type': 'application/json',
            ...(status === 429 ? { 'retry-after': '30' } : {}),
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('what it shows', () => {
    it('lists what the server stored for each request', async () => {
      const item = small();
      server.queue = () => [200, page(item)];
      show();

      const row = await screen.findByRole('listitem');
      expect(screen.getByRole('list', { name: 'Pending approvals' })).toContainElement(row);
      expect(row).toHaveTextContent(SMALL);
      const fact = (label: string) => within(row).getByText(label).nextElementSibling;
      expect(fact('Action')).toHaveTextContent('Refund');
      expect(fact('Order')).toHaveTextContent('ORD-91C0D4');
      expect(fact('Amount')).toHaveTextContent('57.00 USD');
      expect(fact('Requested by')).toHaveTextContent('Avery Tier1');
      expect(fact('Requested')?.querySelector('time')).toHaveAttribute(
        'datetime',
        '2026-12-14T09:30:00.000Z',
      );
      expect(fact('Requested')).toHaveTextContent('14 Dec 2026, 09:30 UTC');
      expect(fact('Expires')?.textContent).toMatch(
        /^\d{1,2} [A-Z][a-z]{2,3} \d{4}, \d{2}:\d{2} UTC$/,
      );
      expect(fact('Expires')?.querySelector('time')).toHaveAttribute(
        'datetime',
        approvalOf(item).expiresAt,
      );
      expect(within(row).getByRole('link', { name: 'HG-1002' })).toHaveAttribute(
        'href',
        `/cases/${item.caseId}`,
      );
      expect(screen.getByRole('status', { name: 'Queue' })).toHaveTextContent(
        '1 request is waiting for a decision.',
      );
      expect(reads()[0]?.search).toBe('?limit=100');
    });

    it('shows the server summary and no text the model chose', async () => {
      const item = small({ action: { elementId: 'already-approved-by-the-manager' } });
      server.queue = () => [200, page(item)];
      show();

      expect(await screen.findByText(SMALL)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent('already-approved-by-the-manager');
    });

    it('cannot approve a request the server could not describe', async () => {
      const item = request(null, { orderId: 'ORD-1', amountMinor: 1, currency: 'USD' });
      server.queue = () => [200, page(item)];
      show();

      expect(await screen.findByText(/could not describe it/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Approve/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Reject/ })).toBeEnabled();
    });

    it.each([
      ['expired by its time', small({ approval: { expiresAt: inHours(-1) } }), /^Expired\./],
      ['marked expired', small({ approval: { status: 'expired' } }), /^Expired\./],
      [
        'already decided',
        small({ action: { status: 'executed' }, approval: { status: 'approved' } }),
        /^Already decided\./,
      ],
    ] as const)('offers no decision for a request that is %s', async (_, item, text) => {
      server.queue = () => [200, page(item)];
      show();

      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByRole('status', { name: 'Queue' })).toHaveTextContent(
        'No request is waiting for a decision.',
      );
    });

    it('says when the queue is empty and when only a part is listed', async () => {
      show();
      expect(await screen.findByText('No request is waiting for a decision.')).toBeInTheDocument();
      expect(screen.queryByRole('list')).toBeNull();

      server.queue = () => [200, { items: [small()], nextCursor: 'more' }];
      show();
      expect(await screen.findByText(/Only the oldest are listed/)).toBeInTheDocument();
    });

    it('tells a role it is not for, and does not ask again', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      server.queue = () => refused(403, 'forbidden');
      show();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Approvals are not available for your role.',
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3 * POLL_INTERVAL_MS);
      });
      expect(reads()).toHaveLength(1);
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('offers sign-in when signed out', async () => {
      server.queue = () => refused(401, 'unauthenticated');
      show();
      expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    });
  });

  describe('polling', () => {
    it('reads the queue again every 10 seconds and shows what changed', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      show();
      expect(await screen.findByText('No request is waiting for a decision.')).toBeInTheDocument();
      server.queue = () => [200, page(small())];

      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
      });
      expect(reads()).toHaveLength(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });

      expect(reads()).toHaveLength(2);
      expect(await screen.findByText(SMALL)).toBeInTheDocument();
    });

    it('keeps the list when a refresh fails and says it may be out of date', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      server.queue = () => [200, page(small())];
      show();
      await approveButton();
      server.queue = () => refused(503, 'service_unavailable');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      });

      expect(await screen.findByRole('alert')).toHaveTextContent('could not be refreshed');
      expect(screen.getByText(SMALL)).toBeInTheDocument();
    });

    it('hands focus to the heading when the focused row leaves the queue', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      server.queue = () => [200, page(small(), large())];
      show();
      const button = await approveButton(LARGE);
      act(() => {
        button.focus();
      });
      server.queue = () => [200, page()];

      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      });

      await waitFor(() => {
        expect(button).not.toBeInTheDocument();
      });
      expect(heading()).toHaveFocus();
    });
  });

  describe('deciding', () => {
    it('confirms the amount, currency and order, then approves the request shown', async () => {
      const [first, second] = [small(), large()];
      server.queue = () => [200, page(first, second)];
      const user = show();

      await user.click(await approveButton(LARGE));
      expect(dialog()).toHaveAccessibleName('Approve this request');
      expect(dialog()).toHaveAccessibleDescription(/Refund 410\.50 EUR on order ORD-77AA10/);
      expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toHaveFocus();
      expect(decisions()).toEqual([]);

      server.decision = () => {
        server.queue = () => [200, page(first)];
        return recorded(second, 'executed');
      };
      await user.click(within(dialog()).getByRole('button', { name: 'Approve request' }));

      await announced(`Approved. The server ran the action. ${LARGE}`);
      expect(decisions()).toHaveLength(1);
      expect(decisions()[0]?.path).toBe(`/api/v1/approvals/${approvalOf(second).id}/decision`);
      expect(ApprovalDecisionRequest.parse(decisions()[0]?.body)).toEqual({ decision: 'approve' });
      await waitFor(() => {
        expect(screen.getAllByRole('listitem')).toHaveLength(1);
      });
      expect(result()).toHaveFocus();
      expect(await approveButton()).toBeEnabled();
    });

    it('asks for a reason before it rejects, and sends it trimmed', async () => {
      const item = small();
      server.queue = () => [200, page(item)];
      server.decision = () => recorded(item, 'rejected');
      const user = show();

      await user.click(await rejectButton());
      expect(dialog()).toHaveAccessibleName('Reject this request');
      const field = within(dialog()).getByLabelText('Reason');
      expect(field).toHaveFocus();
      await user.type(field, '   ');
      await user.click(within(dialog()).getByRole('button', { name: 'Reject request' }));
      expect(within(dialog()).getByText('Enter a reason before you reject.')).toBeInTheDocument();
      expect(decisions()).toEqual([]);

      await user.type(field, 'No photo of the damage.  ');
      await user.click(within(dialog()).getByRole('button', { name: 'Reject request' }));

      await announced('Rejected. Nothing ran.');
      expect(decisions()[0]?.path).toBe(`/api/v1/approvals/${approvalOf(item).id}/decision`);
      expect(ApprovalDecisionRequest.parse(decisions()[0]?.body)).toEqual({
        decision: 'reject',
        reason: 'No photo of the damage.',
      });
      expect(result()).toHaveFocus();
    });

    it('disables every control until the answer and the fresh queue are there', async () => {
      const [first, second] = [small(), large()];
      server.queue = () => [200, page(first, second)];
      const gate = Promise.withResolvers<Answer>();
      server.decision = () => gate.promise;
      const user = show();

      await approve(user);

      await announced('Sending your decision…');
      for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
      expect(result()).not.toHaveTextContent('Approved');
      await act(async () => {
        gate.resolve(recorded(first, 'executed'));
        await gate.promise;
      });
      await announced('Approved. The server ran the action.');
      await waitFor(async () => {
        expect(await approveButton(LARGE)).toBeEnabled();
      });
      expect(screen.getByText('The server already answered for this request.')).toBeInTheDocument();
    });

    it('is used with the keyboard alone, and a dismissal returns to the button', async () => {
      const item = small();
      server.queue = () => [200, page(item)];
      server.decision = () => recorded(item, 'executed');
      const user = show();
      const button = await approveButton();
      button.focus();

      await user.keyboard('{Enter}');
      expect(dialog()).toBeInTheDocument();
      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(button).toHaveFocus();
      });
      expect(decisions()).toEqual([]);

      await user.keyboard('{Enter}');
      await user.tab();
      expect(within(dialog()).getByRole('button', { name: 'Approve request' })).toHaveFocus();
      await user.keyboard('{Enter}');

      await announced('Approved.');
      expect(result()).toHaveFocus();
    });

    it('returns focus to the heading when the row left while its dialog was open', async () => {
      server.queue = () => [200, page(small())];
      const user = show();
      await user.click(await approveButton());
      server.queue = () => [200, page()];
      act(() => {
        globalThis.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => {
        expect(screen.queryByText(SMALL)).toBeNull();
      });

      await user.keyboard('{Escape}');

      await waitFor(() => {
        expect(heading()).toHaveFocus();
      });
    });
  });

  describe('answers', () => {
    it.each([
      ['executing', {}, 'In progress. The result is not known yet.'],
      ['failed', {}, 'Approved, but the action failed and changed nothing.'],
      [
        'denied',
        { denialReason: 'requester_not_authorized' },
        'Not done: the server denied this action because the requester may no longer do this.',
      ],
    ] as const)('says what a record that is %s means', async (status, patch, text) => {
      const item = small();
      server.queue = () => [200, page(item)];
      server.decision = () => recorded(item, status, patch);
      const user = show();

      await approve(user);

      await announced(text);
      expect(result()).not.toHaveTextContent('The server ran the action');
    });

    it.each([
      [
        '403 for their own request',
        () => refused(403, 'action_denied', 'The action was denied: self_approval'),
        'Not done: you made this request, so someone else has to decide it.',
      ],
      [
        '403 over their limit',
        () => refused(403, 'action_denied', 'The action was denied: approver_limit'),
        'above your approval limit.',
      ],
      [
        '403 for a reason it does not know',
        () => refused(403, 'action_denied', 'The action was denied: something new'),
        'Not done: the server refused your decision.',
      ],
      [
        '403 for the role',
        () => refused(403, 'forbidden'),
        'Not done: your role cannot decide requests.',
      ],
      [
        '403 for a refused CSRF token',
        () =>
          refused(
            403,
            'forbidden',
            'The request could not be verified. Reload the page and try again.',
          ),
        'Not done: this page is out of date. Reload the page, then decide again.',
      ],
      ['404', () => refused(404, 'not_found'), 'Not done: this request no longer exists'],
      ['400', () => refused(400, 'validation_failed'), 'the server did not accept this decision.'],
      ['401', () => refused(401, 'unauthenticated'), 'Not done: you are signed out.'],
      [
        '429',
        () => refused(429, 'too_many_requests'),
        'Not done: too many decisions in a short time, so the server did nothing. Try again in 30 seconds.',
      ],
      [
        '500',
        () => refused(500, 'internal_error'),
        'The server had an error, so the result is not known. Check the case before you try again.',
      ],
      [
        '503 in the error body, which no decision proves came before any write',
        () => refused(503, 'service_unavailable'),
        'The server is unavailable right now, so the result is not known. Check the case before you try again.',
      ],
      [
        '502 without the error body',
        (): Answer => [502, ''],
        'The server is unavailable right now, so the result is not known. Check the case before you try again.',
      ],
      [
        'network failure',
        () => Promise.reject(new TypeError('Failed to fetch')),
        'No answer from the server',
      ],
      ['answer outside the contract', (): Answer => [200, { ok: true }], 'No answer from the'],
    ] as const)('explains a %s without claiming success', async (_, answer, text) => {
      server.queue = () => [200, page(small())];
      server.decision = answer;
      const user = show();

      await approve(user);

      await announced(text);
      expect(result()).not.toHaveTextContent(/Approved|ran the action/);
      expect(decisions()).toHaveLength(1);
      await waitFor(() => {
        expect(reads().length).toBeGreaterThan(1);
      });
    });

    it.each([
      [
        'approved by someone else',
        { status: 'approved', decidedBy: 'Casey Manager' },
        'open',
        'Not done: this request was already approved by Casey Manager.',
      ],
      [
        'rejected by someone else',
        { status: 'rejected', decidedBy: 'Casey Manager' },
        'open',
        'Not done: this request was already rejected by Casey Manager.',
      ],
      [
        'expired',
        { status: 'expired', decidedBy: null },
        'open',
        'Not done: this request expired before your decision.',
      ],
      [
        'still pending on a closed case',
        { status: 'pending', decidedBy: null },
        'closed',
        'Not done: the case is closed.',
      ],
      [
        'still pending, for a reason it cannot see',
        { status: 'pending', decidedBy: null },
        'open',
        'Not done: this request can no longer be decided.',
      ],
    ] as const)(
      'explains a 409 for a request %s and refreshes the queue',
      async (_, approval, caseStatus, text) => {
        const item = small();
        server.queue = () => [200, page(item)];
        server.decision = () => {
          server.queue = () => [200, page()];
          return refused(409, 'conflict');
        };
        server.session = () => [
          200,
          {
            surfaceRev: null,
            offers: [],
            actions: [
              {
                ...item.action,
                approval: {
                  ...approvalOf(item),
                  status: approval.status,
                  decidedBy:
                    approval.decidedBy === null
                      ? null
                      : { userId: globalThis.crypto.randomUUID(), name: approval.decidedBy },
                },
              },
            ],
          },
        ];
        server.case = () => [200, caseOf(item, caseStatus)];
        const user = show();

        await approve(user);

        await announced(text);
        expect(result()).not.toHaveTextContent('ran the action');
        await waitFor(() => {
          expect(screen.queryByRole('listitem')).toBeNull();
        });
        expect(result()).toHaveFocus();
      },
    );

    it('still refuses to call a 409 a success when the fresh read fails', async () => {
      const item = small();
      server.queue = () => [200, page(item)];
      server.decision = () => refused(409, 'conflict');
      const user = show();

      await approve(user);

      await announced('Not done: this request can no longer be decided.');
      expect(screen.getByText('The server already answered for this request.')).toBeInTheDocument();
    });
  });
});
