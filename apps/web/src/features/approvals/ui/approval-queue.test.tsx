import {
  ApprovalDecisionRequest,
  newId,
  type ActionRecord,
  type ApprovalItem,
  type Case,
  type ListApprovalsResponse,
  type PolicyVersionSummary,
} from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POLL_INTERVAL_MS } from '../hooks/use-approvals';
import type { Approval } from '../models/approval';
import type { SignedInPerson } from '../models/signed-in-person';
import { createApprovalRequest } from '../testing/approval-request';
import { ApprovalQueue, type ApprovalQueueProps } from './approval-queue';

const address = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { current: '/approvals' };
  return {
    state,
    go: (next: string) => {
      state.current = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useRouter: () => ({ push: address.go }),
    useSearchParams: () => {
      const now = useSyncExternalStore(address.subscribe, () => address.state.current);
      return new URL(now, 'https://caselens.test').searchParams;
    },
  };
});

type Answer = readonly [number, unknown];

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
const NONE_WAITING = 'No request is waiting.';

const request = (
  summary: string | null,
  args: ActionRecord['args'],
  patch: { action?: Partial<ActionRecord>; approval?: Partial<Approval>; caseRef?: string } = {},
): ApprovalItem =>
  createApprovalRequest({
    caseRef: patch.caseRef ?? 'HG-1002',
    action: { args, summary, ...patch.action },
    approval: { expiresAt: inHours(20), ...patch.approval },
  });

const small = (patch?: Parameters<typeof request>[2]) =>
  request(SMALL, { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' }, patch);
const large = () =>
  request(
    LARGE,
    { orderId: 'ORD-77AA10', amountMinor: 41_050, currency: 'EUR' },
    { caseRef: 'HG-1005' },
  );

const approvalOf = (approvalRequest: ApprovalItem): Approval => {
  if (approvalRequest.action.approval === null) throw new Error('The request has no approval');
  return approvalRequest.action.approval;
};

const page = (...items: ApprovalItem[]): ListApprovalsResponse => ({ items, nextCursor: null });

const recorded = (
  approvalRequest: ApprovalItem,
  status: ActionRecord['status'],
  patch: Partial<ActionRecord> = {},
): Answer => [
  status === 'executing' ? 202 : 200,
  { action: { ...approvalRequest.action, status, ...patch } },
];

const refused = (status: number, code: string, message = 'Refused'): Answer => [
  status,
  { error: { code, message, requestId: 'r' } },
];

const caseOf = (approvalRequest: ApprovalItem, status: Case['status']): Case => ({
  id: approvalRequest.caseId,
  externalRef: approvalRequest.caseRef,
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
  policies: () => Answer | Promise<Answer>;
} = {
  queue: () => [200, page()],
  decision: () => [500, {}],
  session: () => [500, {}],
  case: () => [500, {}],
  policies: () => [500, {}],
};

const MANAGER: SignedInPerson = { userId: globalThis.crypto.randomUUID(), role: 'manager' };

const policy = (patch: Partial<PolicyVersionSummary> = {}): PolicyVersionSummary => ({
  id: newId('policyVersion'),
  version: 3,
  status: 'active',
  limits: {
    refundApprovalLimitMinor: { tier1: 5000, tier2: 50_000, manager: 500_000, admin: 0 },
  },
  createdAt: '2026-12-01T00:00:00.000Z',
  ...patch,
});

function show(props: Partial<ApprovalQueueProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ApprovalQueue person={MANAGER} personProblem={null} {...props} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const reads = () => sent.filter((one) => one.path === '/api/v1/approvals');
const decisions = () => sent.filter((one) => one.method === 'POST');
const result = () => screen.getByRole('status', { name: 'Decision result' });
const dialog = () => screen.getByRole('dialog');
const queuePanel = () => screen.getByRole('tabpanel', { name: 'Waiting' });
const approveButton = (summary = SMALL) =>
  screen.findByRole('button', { name: `Approve refund: ${summary}` });
const rejectButton = (summary = SMALL) =>
  screen.findByRole('button', { name: `Reject…: ${summary}` });
const part = (row: HTMLElement, name: RegExp) => within(row).getByRole('group', { name });

async function announced(text: string) {
  await waitFor(() => {
    expect(result()).toHaveTextContent(text);
  });
}

async function approve(user: ReturnType<typeof userEvent.setup>, summary = SMALL) {
  await user.click(await approveButton(summary));
  await user.click(within(dialog()).getByRole('button', { name: 'Approve refund' }));
}

describe('ApprovalQueue', () => {
  beforeEach(() => {
    sent.length = 0;
    address.state.current = '/approvals';
    server.policies = () => [500, {}];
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
              : pathname === '/api/v1/policies'
                ? server.policies()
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
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      show();

      const row = await screen.findByRole('listitem');
      expect(screen.getByRole('list', { name: 'Pending approvals' })).toContainElement(row);
      expect(row).toHaveTextContent(SMALL);
      const fact = (label: string) => within(row).getByText(label).nextElementSibling;
      const effect = part(row, /^Record Effect written by the server$/);
      expect(within(effect).getByRole('heading')).toHaveTextContent('57.00 USD');
      expect(effect).toHaveTextContent('Refund on order ORD-91C0D4, case HG-1002');
      expect(fact('Requested by')).toHaveTextContent('Avery Tier1');
      expect(fact('Sent')?.querySelector('time')).toHaveAttribute(
        'datetime',
        '2026-12-14T09:30:00.000Z',
      );
      expect(fact('Sent')).toHaveTextContent('14 Dec 2026, 09:30 UTC');
      expect(fact('Expires')?.textContent).toMatch(
        /^\d{1,2} [A-Z][a-z]{2,3} \d{4}, \d{2}:\d{2} UTC$/,
      );
      expect(fact('Expires')?.querySelector('time')).toHaveAttribute(
        'datetime',
        approvalOf(approvalRequest).expiresAt,
      );
      const links = within(row).getAllByRole('link', { name: 'HG-1002' });
      expect(links).toHaveLength(2);
      for (const link of links)
        expect(link).toHaveAttribute('href', `/cases/${approvalRequest.caseId}`);
      expect(screen.getByRole('status', { name: 'Queue' })).toHaveTextContent(
        '1 request is waiting for a decision.',
      );
      expect(reads()[0]?.search).toBe('?limit=100');
    });

    it('keeps the three parts, the panel and their headings in order', async () => {
      server.queue = () => [200, page(small())];
      show();

      const row = await screen.findByRole('listitem');
      const parts = within(row).getAllByRole('group');
      expect(parts.map((one) => one.firstElementChild?.textContent)).toEqual([
        'Record Effect written by the server',
        'Policy Needed role',
        'Request Sent by a person',
      ]);
      const panel = within(row).getByRole('region', { name: 'Your decision' });
      expect(parts.at(-1)?.compareDocumentPosition(panel)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      const headings = within(row).getAllByRole('heading');
      expect(headings.map((one) => [one.tagName, one.textContent])).toEqual([
        ['H2', `${SMALL}57.00 USD`],
        ['H3', 'Why it needs approval'],
        ['H3', 'Your decision'],
      ]);
    });

    it('shows the server summary and no text the model chose', async () => {
      const approvalRequest = small({ action: { elementId: 'already-approved-by-the-manager' } });
      server.queue = () => [200, page(approvalRequest)];
      show();

      expect(await screen.findByText(SMALL)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent('already-approved-by-the-manager');
    });

    it('cannot approve a request the server could not describe', async () => {
      const approvalRequest = request(null, { orderId: 'ORD-1', amountMinor: 1, currency: 'USD' });
      server.queue = () => [200, page(approvalRequest)];
      show();

      expect(await screen.findByText(/could not describe it/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Approve/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Reject/ })).toBeEnabled();
    });

    it.each([
      ['expired by its time', small({ approval: { expiresAt: inHours(-1) } }), /^Expired\. It can/],
      ['marked expired', small({ approval: { status: 'expired' } }), /^Expired\. It can/],
      [
        'already decided',
        small({ action: { status: 'executed' }, approval: { status: 'approved' } }),
        /^Already decided\./,
      ],
    ] as const)('offers no decision for a request that is %s', async (_, approvalRequest, text) => {
      server.queue = () => [200, page(approvalRequest)];
      show();

      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByRole('status', { name: 'Queue' })).toHaveTextContent(
        'No request is waiting for a decision.',
      );
    });

    it('says when the queue is empty and when only a part is listed', async () => {
      show();
      expect(await screen.findByText(NONE_WAITING)).toBeInTheDocument();
      expect(screen.queryByRole('list')).toBeNull();

      server.queue = () => [200, { items: [small()], nextCursor: 'more' }];
      show();
      expect(await screen.findByText(/Only the oldest are listed/)).toBeInTheDocument();
    });

    const expired = () => small({ approval: { expiresAt: inHours(-1) } });
    const own = () => small({ action: { requestedBy: { userId: MANAGER.userId, name: 'Me' } } });
    const MORE = ' Only the oldest are listed; the next ones follow as these are decided.';

    it.each([
      ['pending', 'whole', [expired()], 'No request is waiting for a decision.'],
      ['pending', 'whole', [small()], '1 request is waiting for a decision.'],
      ['pending', 'whole', [small(), large()], '2 requests are waiting for a decision.'],
      ['pending', 'whole', [small(), expired()], '1 request is waiting for a decision.'],
      ['pending', 'whole', [small(), own()], '2 requests are waiting for a decision.'],
      ['pending', 'part', [expired()], `No request is waiting for a decision.${MORE}`],
      ['pending', 'part', [small()], `1 request is waiting for a decision.${MORE}`],
      ['pending', 'part', [small(), large()], `2 requests are waiting for a decision.${MORE}`],
      ['approved', 'whole', [small()], '1 request.'],
      ['rejected', 'whole', [small(), large()], '2 requests, the oldest first.'],
      ['expired', 'part', [small()], '1 request. Only the oldest are listed.'],
      [
        'approved',
        'part',
        [small(), large()],
        '2 requests, the oldest first. Only the oldest are listed.',
      ],
    ] as const)('counts the %s requests of a %s list: %#', async (status, extent, items, text) => {
      address.state.current = `/approvals?status=${status}`;
      server.queue = () => [200, { items, nextCursor: extent === 'whole' ? null : 'more' }];
      show();

      await screen.findByRole('list');
      expect(screen.getByRole('status', { name: 'Queue' }).textContent).toBe(text);
    });

    it('shows no request before the limits are there, or their sentence would move a card', async () => {
      const gate = Promise.withResolvers<Answer>();
      server.policies = () => gate.promise;
      server.queue = () => [200, page(small())];
      show();
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      });

      expect(screen.getByText('Loading requests…')).toBeInTheDocument();
      expect(screen.queryByRole('list')).toBeNull();

      gate.resolve([200, { items: [policy()] }]);
      expect(await approveButton()).toBeEnabled();
      expect(screen.queryByText('Loading requests…')).toBeNull();
    });

    it.each([
      ['/approvals', 1],
      ['/approvals?status=rejected', 0],
    ])('loads %s in the shape of one request, with %i decision panel', async (at, panels) => {
      address.state.current = at;
      server.queue = () => new Promise<Answer>(() => undefined);
      show();

      expect(await screen.findByText('Loading requests…')).toHaveAttribute('role', 'status');
      const [skeleton] = document.querySelectorAll('.seen-after-a-moment[aria-hidden="true"]');
      expect(skeleton).toHaveTextContent(/^Record\s*Policy\s*Request\s*$/);
      expect(skeleton?.querySelectorAll('[data-skeleton="panel"]')).toHaveLength(panels);
      expect(screen.queryByRole('group')).toBeNull();
    });

    it('shows no request before the server said who is signed in', async () => {
      server.queue = () => [200, page(small())];
      show({ person: undefined });
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      });

      expect(screen.getByText('Loading requests…')).toBeInTheDocument();
      expect(screen.queryByRole('list')).toBeNull();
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
      expect(await screen.findByText(NONE_WAITING)).toBeInTheDocument();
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

    it('reads the queue again when asked to after a failed refresh', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      server.queue = () => [200, page(small())];
      show();
      await approveButton();
      server.queue = () => refused(503, 'service_unavailable');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      });
      const again = await screen.findByRole('button', { name: 'Try again' });
      server.queue = () => [200, page(small(), large())];
      const before = reads().length;

      act(() => {
        again.click();
      });

      expect(await approveButton(LARGE)).toBeEnabled();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(reads()).toHaveLength(before + 1);
    });

    it('shows that it tries again after a failed refresh, keeps the list, and polls in silence', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      server.queue = () => [200, page(small())];
      show();
      await approveButton();
      server.queue = () => refused(503, 'service_unavailable');
      const poll = () =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
        });
      await poll();
      const button = await screen.findByRole('button', { name: 'Try again' });
      const gate = Promise.withResolvers<Answer>();
      server.queue = () => gate.promise;
      const before = reads().length;

      act(() => {
        button.focus();
        button.click();
        button.click();
      });

      await waitFor(() => {
        expect(button).toHaveAccessibleName('Trying again…');
      });
      expect(button).toHaveFocus();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText(SMALL)).toBeInTheDocument();
      expect(reads()).toHaveLength(before + 1);
      await act(async () => {
        gate.resolve(refused(503, 'service_unavailable'));
        await gate.promise;
      });
      expect(await screen.findByRole('alert')).toHaveTextContent('could not be refreshed');
      expect(button).toHaveAccessibleName('Try again');

      const held = Promise.withResolvers<Answer>();
      server.queue = () => held.promise;
      const failure = screen.getByRole('alert');
      await poll();
      expect(reads()).toHaveLength(before + 2);
      expect(screen.getByRole('alert')).toBe(failure);
      expect(button).toHaveAccessibleName('Try again');
      await act(async () => {
        held.resolve([200, page(small())]);
        await held.promise;
      });
      await waitFor(() => {
        expect(button).not.toBeInTheDocument();
      });
      expect(queuePanel()).toHaveFocus();
    });

    it('hands focus to the panel when a poll takes "Try again" away', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      server.queue = () => refused(500, 'internal_error');
      show();
      const button = await screen.findByRole('button', { name: 'Try again' });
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
      expect(queuePanel()).toHaveFocus();
    });

    describe('after a failed first read', () => {
      const FAILED = 'alert: Error: The requests could not be loaded.';
      const LOADING = 'status: Loading requests…';
      const FAILED_429 =
        'alert: Error: The requests could not be loaded. Too many requests in a short time. Try again in 30 seconds.';
      let observer: MutationObserver | undefined;

      afterEach(() => {
        observer?.disconnect();
      });

      /** Every live region that appears in the panel or changes its words, in order. */
      function listen(): string[] {
        const heard: string[] = [];
        const known = new WeakMap<Element, string>();
        const read = () => {
          const panel = screen.getByRole('tabpanel');
          for (const region of panel.querySelectorAll('[role=alert], [role=status]')) {
            const words = (region.querySelector('p') ?? region).textContent;
            if (known.get(region) === words) continue;
            known.set(region, words);
            heard.push(`${region.getAttribute('role') ?? ''}: ${words}`);
          }
        };
        read();
        observer = new MutationObserver(read);
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
        return heard;
      }

      const settle = () =>
        act(async () => {
          await new Promise((resolve) => {
            setTimeout(resolve, 60);
          });
        });

      async function pollFor(seconds: number) {
        for (let passed = 0; passed < seconds * 1000; passed += POLL_INTERVAL_MS) {
          await act(async () => {
            await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
          });
          await settle();
        }
      }

      /** An answer that takes a moment, or the page never gets to show that it loads. */
      const slowly = (answer: Answer) => async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 10);
        });
        return answer;
      };

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        server.queue = slowly(refused(500, 'internal_error'));
      });

      it('announces the failure once in 30 seconds of polling', async () => {
        show();
        const heard = listen();
        await settle();
        const button = screen.getByRole('button', { name: 'Try again' });
        act(() => {
          button.focus();
        });

        await pollFor(30);

        expect(reads()).toHaveLength(4);
        expect(heard).toEqual([LOADING, FAILED]);
        expect(button).toHaveFocus();
      });

      it('announces the result of "Try again", and is silent again after it', async () => {
        show();
        const heard = listen();
        await settle();
        await pollFor(10);
        heard.length = 0;

        act(() => {
          screen.getByRole('button', { name: 'Try again' }).click();
        });
        await settle();
        expect(heard).toEqual([LOADING, FAILED]);

        await pollFor(30);
        expect(reads()).toHaveLength(6);
        expect(heard).toEqual([LOADING, FAILED]);
      });

      it('announces another problem and the requests, without "Loading"', async () => {
        show();
        const heard = listen();
        await settle();
        heard.length = 0;

        server.queue = slowly(refused(429, 'rate_limited'));
        await pollFor(20);
        expect(heard).toEqual([FAILED_429]);

        server.queue = slowly([200, page(small())]);
        await pollFor(10);
        expect(heard).toEqual([FAILED_429, 'status: 1 request is waiting for a decision.']);
      });

      it('says that another tab loads, and not what failed in the first', async () => {
        show();
        await settle();
        const heard = listen();
        heard.length = 0;
        const gate = Promise.withResolvers<Answer>();
        server.queue = () => gate.promise;

        act(() => {
          address.go('/approvals?status=approved');
        });
        await settle();

        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByText('Loading requests…')).toBeInTheDocument();
      });
    });

    it('keeps both live regions in the page through a poll, an empty list and a decision', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const [first, second] = [small(), large()];
      const poll = () =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
        });
      const count = () => screen.getByRole('status', { name: 'Queue' });
      server.queue = () => [200, page(first, second)];
      const user = show();
      await approveButton(LARGE);
      const regions = [result(), count()];

      server.queue = () => [200, page(first)];
      await poll();
      await waitFor(() => {
        expect(count()).toHaveTextContent('1 request is waiting for a decision.');
      });
      expect(result()).toBe(regions[0]);
      expect(count()).toBe(regions[1]);

      server.decision = () => {
        server.queue = () => [200, page()];
        return recorded(first, 'executed');
      };
      await approve(user);
      await announced('Approved. The server ran the action.');
      await waitFor(() => {
        expect(count()).toHaveTextContent(NONE_WAITING);
      });
      expect(result()).toBe(regions[0]);
      expect(count()).toBe(regions[1]);

      server.queue = () => [200, page(second)];
      await poll();
      await waitFor(() => {
        expect(count()).toHaveTextContent('1 request is waiting for a decision.');
      });
      expect(result()).toBe(regions[0]);
      expect(count()).toBe(regions[1]);
    });

    it('takes no focus when the row that leaves had lost it before', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      server.queue = () => [200, page(small())];
      show();
      const button = await approveButton();
      act(() => {
        button.focus();
      });
      act(() => {
        button.blur();
      });
      server.queue = () => [200, page()];

      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      });

      await waitFor(() => {
        expect(button).not.toBeInTheDocument();
      });
      expect(document.body).toHaveFocus();
    });

    it('hands focus to the panel when the focused row leaves the queue', async () => {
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
      expect(queuePanel()).toHaveFocus();
    });
  });

  describe('deciding', () => {
    it('confirms the amount, currency and order, then approves the request shown', async () => {
      const [first, second] = [small(), large()];
      server.queue = () => [200, page(first, second)];
      const user = show();

      await user.click(await approveButton(LARGE));
      expect(dialog()).toHaveAccessibleName(`${LARGE}?`);
      expect(dialog()).toHaveAccessibleDescription('The server runs it as soon as you approve.');
      expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toHaveFocus();
      expect(decisions()).toEqual([]);

      server.decision = () => {
        server.queue = () => [200, page(first)];
        return recorded(second, 'executed');
      };
      await user.click(within(dialog()).getByRole('button', { name: 'Approve refund' }));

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

    it('asks for the queue and the limits, then sends the decision and reads the queue once', async () => {
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      server.decision = () => recorded(approvalRequest, 'executed');
      const user = show();

      await approve(user);
      await announced('Approved. The server ran the action.');
      expect(
        await screen.findByText('The server already answered for this request.'),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(sent.map(({ method, path }) => `${method} ${path}`)).toEqual([
          'GET /api/v1/approvals',
          'GET /api/v1/policies',
          // This page has no CSRF cookie yet, so the client asks for one.
          'GET /api/v1/me',
          `POST /api/v1/approvals/${approvalOf(approvalRequest).id}/decision`,
          'GET /api/v1/approvals',
        ]);
      });
    });

    it('asks for a reason before it rejects, and sends it trimmed', async () => {
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      server.decision = () => recorded(approvalRequest, 'rejected');
      const user = show();

      await user.click(await rejectButton());
      expect(dialog()).toHaveAccessibleName('Reject this refund?');
      const field = within(dialog()).getByLabelText('Reason');
      expect(field).toHaveFocus();
      expect(field).toHaveAccessibleDescription('At most 500 characters.');
      await user.type(field, '   ');
      await user.click(within(dialog()).getByRole('button', { name: 'Reject refund' }));
      expect(within(dialog()).getByRole('alert')).toHaveTextContent(
        'Enter a reason before you reject.',
      );
      expect(field).toHaveAccessibleDescription(
        'Enter a reason before you reject. At most 500 characters.',
      );
      expect(field).toHaveFocus();
      expect(decisions()).toEqual([]);

      await user.type(field, 'No photo of the damage.  ');
      await user.click(within(dialog()).getByRole('button', { name: 'Reject refund' }));

      await announced('Rejected. Nothing ran.');
      expect(decisions()[0]?.path).toBe(
        `/api/v1/approvals/${approvalOf(approvalRequest).id}/decision`,
      );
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
      expect(result()).toHaveTextContent(new RegExp(`^Sending your decision… ${SMALL}$`));
      expect(result()).toHaveAttribute('data-room-for', `The server ran the action. ${SMALL}`);
      expect(result()).toHaveFocus();
      const pending = screen.getByRole('button', { name: 'Approving…' });
      expect(pending).toHaveClass('w-full');
      expect(pending).toHaveAttribute('aria-disabled', 'true');
      await user.click(pending);
      expect(screen.queryByRole('dialog')).toBeNull();
      const others = screen.getAllByRole('button').filter((button) => button !== pending);
      expect(others).toHaveLength(3);
      for (const button of others) expect(button).toBeDisabled();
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
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      server.decision = () => recorded(approvalRequest, 'executed');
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
      expect(within(dialog()).getByRole('button', { name: 'Approve refund' })).toHaveFocus();
      await user.keyboard('{Enter}');

      await announced('Approved.');
      expect(result()).toHaveFocus();
    });

    it('returns focus to the panel when the row left while its dialog was open', async () => {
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
        expect(queuePanel()).toHaveFocus();
      });
    });

    it('sends one decision for a double click', async () => {
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      const gate = Promise.withResolvers<Answer>();
      server.decision = () => gate.promise;
      const user = show();

      await user.click(await approveButton());
      await user.dblClick(within(dialog()).getByRole('button', { name: 'Approve refund' }));
      await announced('Sending your decision…');
      await act(async () => {
        gate.resolve(recorded(approvalRequest, 'executed'));
        await gate.promise;
      });

      await announced('Approved. The server ran the action.');
      expect(decisions()).toHaveLength(1);
    });

    it('keeps the reason to copy when the request is decided while it is typed', async () => {
      server.queue = () => [200, page(small())];
      const user = show();
      await user.click(await rejectButton());
      await user.type(within(dialog()).getByLabelText('Reason'), 'No photo');
      server.queue = () => [200, page()];
      act(() => {
        globalThis.dispatchEvent(new Event('visibilitychange'));
      });

      expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
        'This request is no longer waiting for a decision. Your reason was not saved. You can copy it from here.',
      );
      const field = within(dialog()).getByLabelText('Reason');
      expect(field).toHaveValue('No photo');
      expect(field).toHaveAttribute('readonly');
      expect(within(dialog()).queryByRole('button', { name: 'Reject refund' })).toBeNull();
      await user.click(within(dialog()).getByRole('button', { name: 'Close' }));

      await waitFor(() => {
        expect(queuePanel()).toHaveFocus();
      });
      expect(decisions()).toEqual([]);
    });

    it('can still send a reason when only a first page no longer lists the request', async () => {
      const approvalRequest = small();
      server.queue = () => [200, { items: [approvalRequest, large()], nextCursor: 'more' }];
      server.decision = () => recorded(approvalRequest, 'rejected');
      const user = show();
      await user.click(await rejectButton());
      await user.type(within(dialog()).getByLabelText('Reason'), 'No photo');
      server.queue = () => [200, { items: [large()], nextCursor: 'more' }];
      act(() => {
        globalThis.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => {
        expect(screen.queryByText(SMALL)).toBeNull();
      });

      expect(within(dialog()).queryByRole('alert')).toBeNull();
      await user.click(within(dialog()).getByRole('button', { name: 'Reject refund' }));

      await announced('Rejected. Nothing ran.');
      expect(decisions()[0]?.body).toEqual({ decision: 'reject', reason: 'No photo' });
    });

    it('can still send a reason after Back changed the tab, whose list never has the request', async () => {
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      server.decision = () => recorded(approvalRequest, 'rejected');
      const user = show();
      await user.click(await rejectButton());
      await user.type(within(dialog()).getByLabelText('Reason'), 'No photo');
      server.queue = () => [200, page()];
      act(() => {
        address.go('/approvals?status=approved');
      });
      expect(await screen.findByText('No request was approved yet.')).toBeInTheDocument();

      expect(within(dialog()).queryByRole('alert')).toBeNull();
      const field = within(dialog()).getByLabelText('Reason');
      expect(field).toHaveValue('No photo');
      expect(field).not.toHaveAttribute('readonly');
      await user.click(within(dialog()).getByRole('button', { name: 'Reject refund' }));

      await announced('Rejected. Nothing ran.');
      expect(decisions()[0]?.body).toEqual({ decision: 'reject', reason: 'No photo' });
    });

    it.each([
      ['sendReply', { body: 'Hello' }, 'Approve reply', 'Send this reply to the customer?'],
      ['escalateCase', { reason: 'x' }, 'Approve escalation', 'Escalate this case?'],
      ['addNote', { body: 'x' }, 'Approve note', 'Add this note to the case?'],
    ] as const)(
      'names another kind of action in its own words: %s',
      async (actionId, args, verb, title) => {
        const summary = `The server's words for ${actionId}`;
        server.queue = () => [200, page(request(summary, args, { action: { actionId } }))];
        const user = show();

        expect(await screen.findByRole('heading', { name: summary })).toBeInTheDocument();
        expect(screen.getByRole('listitem')).not.toHaveTextContent(/refund/i);
        await user.click(screen.getByRole('button', { name: `${verb}: ${summary}` }));

        expect(dialog()).toHaveAccessibleName(title);
        expect(dialog()).toHaveAccessibleDescription(
          `${summary}. The server runs it as soon as you approve.`,
        );
      },
    );
  });

  describe('who may decide', () => {
    it('offers the requester neither button, and says who decides and how to withdraw', async () => {
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      show({ person: { userId: approvalRequest.action.requestedBy.userId, role: 'tier2' } });

      expect(
        await screen.findByRole('region', { name: 'You sent this request' }),
      ).toHaveTextContent(
        'Someone else has to decide it: a tier 2 agent or a manager.To withdraw it, open case HG-1002 and choose “Reject this request” under Requests.',
      );
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('offers a tier 2 agent no Approve above their role, and Reject as the server does', async () => {
      server.queue = () => [200, page(small({ approval: { requiredRole: 'manager' } }))];
      show({ person: { ...MANAGER, role: 'tier2' } });

      expect(await rejectButton()).toBeEnabled();
      expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
      expect(screen.getByText('Only a manager can approve it.')).toBeInTheDocument();
    });

    it('asks to read the case before the buttons, and says what each does', async () => {
      server.queue = () => [200, page(small())];
      show();

      const button = await approveButton();
      const panel = screen.getByRole('region', { name: 'Your decision' });
      const first = within(panel).getByText(/first\. This page does not show the agent’s warnings/);
      expect(first).toHaveTextContent('Read case HG-1002 first.');
      expect(first.compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(panel).toHaveTextContent(
        'Approving runs the refund at once. Rejecting needs a reason, which Avery Tier1 sees.',
      );
    });

    it('asks again who is signed in when that could not be read', async () => {
      server.queue = () => [200, page(small())];
      const onRetry = vi.fn();
      const user = show({
        person: undefined,
        personProblem: { error: new Error('no'), onRetry },
      });
      await user.click(await screen.findByRole('button', { name: 'Try again' }));
      expect(onRetry).toHaveBeenCalledOnce();
      expect(screen.queryByText(SMALL)).toBeNull();
    });
  });

  describe('why it needs approval', () => {
    const need = async () =>
      part(await screen.findByRole('listitem'), /^Policy/).querySelector('div')?.textContent;
    const SHORT = 'Why it needs approvalNeeds approval by a tier 2 agent.';

    it('gives the limits of the policy the request was made under', async () => {
      server.policies = () => [200, { items: [policy()] }];
      server.queue = () => [200, page(small())];
      show();

      expect(await need()).toBe(
        'Why it needs approvalA tier 1 agent can refund up to 50.00 USD per order in total. This request needs a tier 2 agent, whose limit is 500.00 USD.',
      );
      expect(screen.getByText('Refund limits, v3')).toBeInTheDocument();
    });

    it.each([
      ['the limits can not be read', (): Answer => [500, {}]],
      ['no version is active', (): Answer => [200, { items: [policy({ status: 'retired' })] }]],
      [
        'the active version is newer than the request',
        (): Answer => [200, { items: [policy({ createdAt: '2026-12-15T00:00:00.000Z' })] }],
      ],
    ] as const)('names only the needed role when %s', async (_, answer) => {
      server.policies = answer;
      server.queue = () => [200, page(small())];
      show();

      expect(await need()).toBe(SHORT);
      expect(screen.queryByText(/Refund limits/)).toBeNull();
    });

    it('says what the order already has, and the total with this request', async () => {
      const approvalRequest = {
        ...small(),
        earlierRefunds: { amountMinor: 600, currency: 'USD' as const },
      };
      server.queue = () => [200, page(approvalRequest)];
      show();

      expect(await need()).toBe(
        `${SHORT}6.00 USD was already refunded or requested on this order. With this request it would be 63.00 USD.`,
      );
    });

    it.each([
      ['nothing', small()],
      ['zero', { ...small(), earlierRefunds: { amountMinor: 0, currency: 'USD' as const } }],
      [
        'another currency',
        { ...small(), earlierRefunds: { amountMinor: 5, currency: 'EUR' as const } },
      ],
    ])('says nothing of earlier refunds for %s', async (_, approvalRequest) => {
      server.queue = () => [200, page(approvalRequest)];
      show();
      expect(await need()).toBe(SHORT);
    });
  });

  describe('the tabs', () => {
    const tab = (name: string) => screen.getByRole('tab', { name });
    const decided = (
      status: Approval['status'],
      action: Partial<ActionRecord>,
      approval: Partial<Approval> = {},
    ) =>
      small({
        action,
        approval: {
          status,
          decidedBy: { userId: globalThis.crypto.randomUUID(), name: 'Casey Manager' },
          decidedAt: '2026-12-14T10:00:00.000Z',
          ...approval,
        },
      });

    it('are used with the arrow keys and keep the choice in the address', async () => {
      const user = show();
      await screen.findByText(NONE_WAITING);
      act(() => {
        tab('Waiting').focus();
      });

      await user.keyboard('{ArrowRight}');

      expect(tab('Approved')).toHaveFocus();
      expect(tab('Approved')).toHaveAttribute('aria-selected', 'true');
      expect(address.state.current).toBe('/approvals?status=approved');
      expect(await screen.findByText(/No request was approved yet/)).toBeInTheDocument();
      expect(reads().at(-1)?.search).toBe('?limit=100&status=approved');

      act(() => {
        address.go('/approvals');
      });
      expect(tab('Waiting')).toHaveAttribute('aria-selected', 'true');
      expect(await screen.findByText(NONE_WAITING)).toBeInTheDocument();
    });

    it.each([
      [
        'approved',
        'Approved',
        'No request was approved yet.',
        'Approved requests and their results appear here.',
      ],
      [
        'rejected',
        'Rejected',
        'No request was rejected yet.',
        'Rejected requests and the reasons appear here.',
      ],
      [
        'expired',
        'Expired',
        'No request has expired.',
        'Requests that nobody decided in time appear here.',
      ],
      [
        'nonsense',
        'Waiting',
        'No request is waiting.',
        "Requests over an agent's limit appear here.",
      ],
    ])(
      'open from the address %s, and each says in two lines when it is empty',
      async (status, name, text, detail) => {
        address.state.current = `/approvals?status=${status}`;
        show();
        expect(await screen.findByText(text)).toBeInTheDocument();
        expect(screen.getByText(detail)).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Queue' })).toHaveTextContent(
          `${text} ${detail}`,
        );
        expect(tab(name)).toHaveAttribute('aria-selected', 'true');
      },
    );

    it.each([
      ['approved', { status: 'executed' }, 'Approved. The server ran the action.'],
      ['approved', { status: 'executing' }, 'In progress. The result is not known yet.'],
      ['approved', { status: 'failed' }, 'Approved, but the action failed and changed nothing.'],
      [
        'approved',
        { status: 'denied', denialReason: 'exceeds_refundable' },
        'Not done: the server denied this action because the amount is more than can still be refunded on this order.',
      ],
      ['rejected', { status: 'rejected' }, 'Rejected. Nothing ran.'],
    ] as const)('show who decided and what came of it: %s, %o', async (status, action, text) => {
      address.state.current = `/approvals?status=${status}`;
      server.policies = () => [200, { items: [policy()] }];
      server.queue = () => [200, page(decided(status, action, { reason: 'Seen the photo.' }))];
      show();

      const row = await screen.findByRole('listitem');
      const fact = (label: string) => within(row).getByText(label).nextElementSibling;
      expect(fact('Decided by')).toHaveTextContent('Casey Manager');
      expect(fact('Decided')).toHaveTextContent('14 Dec 2026, 10:00 UTC');
      expect(fact('Reason')).toHaveTextContent('Seen the photo.');
      expect(fact('Result')?.textContent).toBe(text);
      expect(part(row, /^Policy/)).toHaveTextContent('Needed approval by a tier 2 agent.');
      expect(within(row).queryByRole('button')).toBeNull();
      expect(row).not.toHaveTextContent('Your decision');
    });

    it('say that the requester withdrew it, with the reason the case has', async () => {
      address.state.current = '/approvals?status=rejected';
      const requester = { userId: globalThis.crypto.randomUUID(), name: 'Avery Tier1' };
      server.queue = () => [
        200,
        page(
          decided(
            'rejected',
            { status: 'rejected', requestedBy: requester, decisionReason: 'Wrong order' },
            { decidedBy: requester },
          ),
        ),
      ];
      show();

      const row = await screen.findByRole('listitem');
      const fact = (label: string) => within(row).getByText(label).nextElementSibling;
      expect(fact('Withdrawn by')).toHaveTextContent('Avery Tier1');
      expect(fact('Reason')).toHaveTextContent('Wrong order');
    });

    it('say that an expired request was decided by nobody', async () => {
      address.state.current = '/approvals?status=expired';
      server.queue = () => [
        200,
        page(decided('expired', { status: 'expired' }, { decidedBy: null })),
      ];
      show();

      const row = await screen.findByRole('listitem');
      expect(row).toHaveTextContent('Expired. Nobody decided it in time, and nothing ran.');
      expect(row).not.toHaveTextContent('Decided by');
    });
  });

  describe('the order and a failed load', () => {
    const summaries = () =>
      screen.getAllByRole('listitem').map((row) => within(row).getAllByRole('heading')[0]);
    const late = small({ approval: { expiresAt: inHours(20) } });
    const soon = { ...large(), action: { ...large().action } };
    soon.action.approval = { ...approvalOf(late), id: newId('approval'), expiresAt: inHours(2) };

    it('puts the soonest expiry first when the whole queue is here', async () => {
      server.queue = () => [200, page(late, soon)];
      show();
      await approveButton();
      expect(summaries()[0]).toHaveTextContent(LARGE);
    });

    it('keeps the server order of a first page, whose later requests it cannot place', async () => {
      server.queue = () => [200, { items: [late, soon], nextCursor: 'more' }];
      show();
      await approveButton();
      expect(summaries()[0]).toHaveTextContent(SMALL);
    });

    it('offers to load again when the first read failed', async () => {
      server.queue = () => refused(500, 'internal_error');
      const user = show();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The requests could not be loaded.',
      );
      server.queue = () => [200, page(small())];
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await approveButton()).toBeEnabled();
    });

    it('announces that it loads, and keeps the focus in the panel', async () => {
      server.queue = () => refused(500, 'internal_error');
      const user = show();
      const button = await screen.findByRole('button', { name: 'Try again' });
      const gate = Promise.withResolvers<Answer>();
      server.queue = () => gate.promise;
      sent.length = 0;

      await user.click(button);

      const loading = await screen.findByText('Loading requests…');
      expect(loading).toHaveAttribute('role', 'status');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(queuePanel()).toHaveFocus();
      expect(sent.map(({ path }) => path)).toEqual(['/api/v1/approvals']);
      gate.resolve([200, page(small())]);

      expect(await approveButton()).toBeEnabled();
      expect(queuePanel()).toHaveFocus();
    });

    it('announces a second failure, and the button is the next stop', async () => {
      server.queue = () => refused(500, 'internal_error');
      const user = show();
      const first = await screen.findByRole('alert');
      const gate = Promise.withResolvers<Answer>();
      server.queue = () => gate.promise;
      await user.click(screen.getByRole('button', { name: 'Try again' }));

      await screen.findByText('Loading requests…');
      expect(reads()).toHaveLength(2);
      gate.resolve(refused(500, 'internal_error'));
      const button = await screen.findByRole('button', { name: 'Try again' });
      expect(screen.getByRole('alert')).not.toBe(first);
      expect(queuePanel()).toHaveFocus();
      await user.tab();
      expect(button).toHaveFocus();
    });

    it('reads the queue and the person again when both failed', async () => {
      server.queue = () => refused(500, 'internal_error');
      const onRetry = vi.fn();
      const user = show({ person: undefined, personProblem: { error: new Error('no'), onRetry } });
      const button = await screen.findByRole('button', { name: 'Try again' });
      await waitFor(() => {
        expect(reads()).toHaveLength(1);
      });
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
      });

      await user.click(button);

      expect(onRetry).toHaveBeenCalledOnce();
      await waitFor(() => {
        expect(reads()).toHaveLength(2);
      });
    });

    it.each([400, 404])('offers no second try after a %i', async (status) => {
      server.queue = () => refused(status, 'not_found');
      show();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
  });

  describe('the reason of a failed rejection', () => {
    const REASON = 'The photo shows an older crack.';
    const NOT_SAVED = 'The reason you typed was not saved. You can copy it.';
    const NOT_KNOWN = 'It is not known whether your reason was saved. You can copy it.';

    async function reject(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await rejectButton());
      await user.type(within(dialog()).getByLabelText('Reason'), REASON);
      await user.click(within(dialog()).getByRole('button', { name: 'Reject refund' }));
    }

    it.each([
      ['a refusal', () => refused(403, 'action_denied', 'x'), NOT_SAVED],
      ['too many decisions', () => refused(429, 'too_many_requests'), NOT_SAVED],
      ['a request that is gone', () => refused(404, 'not_found'), NOT_SAVED],
      ['a conflict', () => refused(409, 'conflict'), NOT_SAVED],
      ['a server error', () => refused(500, 'internal_error'), NOT_KNOWN],
      ['an unavailable server', () => refused(503, 'service_unavailable'), NOT_KNOWN],
      ['a lost answer', () => Promise.reject(new TypeError('Failed to fetch')), NOT_KNOWN],
      ['an answer outside the contract', (): Answer => [200, { ok: true }], NOT_KNOWN],
    ] as const)('stays to copy after %s', async (_, answer, sentence) => {
      server.queue = () => [200, page(small())];
      server.decision = answer;
      const user = show();

      await reject(user);

      const field = await screen.findByLabelText(sentence);
      expect(field).toHaveValue(REASON);
      expect(field).toHaveAttribute('readonly');
      expect(screen.queryByLabelText(sentence === NOT_SAVED ? NOT_KNOWN : NOT_SAVED)).toBeNull();
      expect(result()).toHaveFocus();
    });

    it('stays when the role may no longer read the queue either', async () => {
      server.queue = () => [200, page(small())];
      server.decision = () => {
        server.queue = () => refused(403, 'forbidden');
        return refused(403, 'forbidden');
      };
      const user = show();

      await reject(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Approvals are not available for your role.',
      );
      expect(screen.getByLabelText(NOT_SAVED)).toHaveValue(REASON);
    });

    it('is gone when the person is signed out', async () => {
      server.queue = () => [200, page(small())];
      server.decision = () => refused(429, 'too_many_requests');
      const user = show();
      await reject(user);
      expect(await screen.findByLabelText(NOT_SAVED)).toHaveValue(REASON);
      await waitFor(async () => {
        expect(await rejectButton()).toBeEnabled();
      });

      server.queue = () => refused(401, 'unauthenticated');
      act(() => {
        globalThis.dispatchEvent(new Event('visibilitychange'));
      });

      expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
      expect(screen.queryByDisplayValue(REASON)).toBeNull();
    });

    it('goes with the next decision, and stays away after a success', async () => {
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      server.decision = () => refused(429, 'too_many_requests');
      const user = show();
      await reject(user);
      await screen.findByLabelText(NOT_SAVED);
      server.decision = () => recorded(approvalRequest, 'rejected');

      await waitFor(async () => {
        expect(await rejectButton()).toBeEnabled();
      });
      await reject(user);

      await announced('Rejected. Nothing ran.');
      expect(screen.queryByDisplayValue(REASON)).toBeNull();
    });

    it('is not shown for a failed approval', async () => {
      server.queue = () => [200, page(small())];
      server.decision = () => refused(429, 'too_many_requests');
      const user = show();

      await approve(user);

      await announced('Not done: too many decisions');
      expect(screen.queryByLabelText(NOT_SAVED)).toBeNull();
      expect(screen.queryByLabelText(NOT_KNOWN)).toBeNull();
    });

    it('is written to no browser storage and no log', async () => {
      const log = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation(() => undefined),
      );
      const store = vi.spyOn(Storage.prototype, 'setItem');
      server.queue = () => [200, page(small())];
      server.decision = () => refused(500, 'internal_error');
      const user = show();

      await reject(user);
      await screen.findByLabelText(NOT_KNOWN);

      expect(store).not.toHaveBeenCalled();
      expect(JSON.stringify(log.map((spy) => spy.mock.calls))).not.toContain(REASON);
      expect(document.cookie).not.toContain('crack');
      vi.restoreAllMocks();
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
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      server.decision = () => recorded(approvalRequest, status, patch);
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
      [
        'answer outside the contract',
        (): Answer => [200, { ok: true }],
        'The server had an error, so the result is not known. Check the case before you try again.',
      ],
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
        'Information: Already decided: Casey Manager approved this request. Your decision changed nothing.',
      ],
      [
        'rejected by someone else',
        { status: 'rejected', decidedBy: 'Casey Manager' },
        'open',
        'Information: Already decided: Casey Manager rejected this request. Your decision changed nothing.',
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
        const approvalRequest = small();
        server.queue = () => [200, page(approvalRequest)];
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
                ...approvalRequest.action,
                approval: {
                  ...approvalOf(approvalRequest),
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
        server.case = () => [200, caseOf(approvalRequest, caseStatus)];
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
      const approvalRequest = small();
      server.queue = () => [200, page(approvalRequest)];
      server.decision = () => refused(409, 'conflict');
      const user = show();

      await approve(user);

      await announced('Not done: this request can no longer be decided.');
      expect(screen.getByText('The server already answered for this request.')).toBeInTheDocument();
    });
  });
});
