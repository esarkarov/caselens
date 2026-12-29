import {
  newId,
  type ActionRecord,
  type ActionRequest,
  type Interaction,
  type SessionActionsResponse,
  type Surface,
} from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import type { Outcome } from '../models/command-outcome';
import type { Pending } from '../models/pending-request';
import { sessionId, snapshot } from '../testing/fake-event-source';
import { sendCommand, type SendCommandPorts } from './send-command';

const body: ActionRequest = {
  idempotencyKey: globalThis.crypto.randomUUID(),
  surfaceId: 'case-view',
  elementId: 'refund',
  args: { orderId: 'ORD-8F3A21', amountMinor: 600, currency: 'USD' },
  surfaceRev: 3,
};

const interaction: Interaction = {
  surfaceId: 'case-view',
  rev: 3,
  elementId: 'refund',
  event: 'submit',
  route: 'agent',
  payload: null,
  clientEventId: '5d3c1c1e-6f0b-4b7e-8f55-1f0a3f0b9c11',
};

const action: Pending = { route: 'action', body, offerKey: 'refund', summary: null };
const card: Pending = { route: 'agent', interaction, offerKey: null, summary: null };
const reject: Pending = { ...card, interaction: { ...interaction, event: 'reject' } };

const record = (status: ActionRecord['status'], patch: Partial<ActionRecord> = {}) => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  actionId: 'issueRefund' as const,
  args: body.args,
  status,
  summary: null,
  requestedBy: { userId: '5d3c1c1e-6f0b-4b7e-8f55-1f0a3f0b9c11', name: 'Tess Tier' },
  createdAt: '2026-12-25T14:00:00.000Z',
  executedAt: null,
  denialReason: null,
  decisionReason: null,
  approval: null,
  ...patch,
});

const listed = (
  blocked: SessionActionsResponse['offers'][number]['blocked'],
  surfaceRev = 3,
): SessionActionsResponse => ({
  surfaceRev,
  offers: [
    {
      elementId: 'refund',
      actionId: 'issueRefund',
      args: body.args,
      summary: null,
      requiredRole: null,
      blocked,
    },
  ],
  actions: [],
});

const surface = (rev: number): Surface => ({
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev,
  root: 'root',
  elements: { root: { id: 'root', type: 'Stack', v: 1, props: {} } },
  state: {},
});

const FAILURE = new Error('refused');
const fail = () => Promise.reject(FAILURE);

/** Every call is written down in order; a port that a test does not give fails it. */
function fakes(given: Partial<SendCommandPorts>) {
  const calls: unknown[][] = [];
  const unexpected = (name: string) => () => {
    throw new Error(`${name} was not expected`);
  };
  const ports: SendCommandPorts = {
    requestAction: (sent) => {
      calls.push(['requestAction', sent]);
      return (given.requestAction ?? unexpected('requestAction'))(sent);
    },
    sendInteraction: (sent) => {
      calls.push(['sendInteraction', sent]);
      return (given.sendInteraction ?? unexpected('sendInteraction'))(sent);
    },
    readActions: () => {
      calls.push(['readActions']);
      return (given.readActions ?? unexpected('readActions'))();
    },
    readSnapshot: () => {
      calls.push(['readSnapshot']);
      return (given.readSnapshot ?? unexpected('readSnapshot'))();
    },
    errorOutcome: (error, route) => {
      calls.push(['errorOutcome', error, route]);
      return (given.errorOutcome ?? unexpected('errorOutcome'))(error, route);
    },
  };
  return { ports, calls };
}

const failingWith = (mapped: Outcome | 'conflict', reads: Partial<SendCommandPorts> = {}) =>
  fakes({ requestAction: fail, sendInteraction: fail, errorOutcome: () => mapped, ...reads });

describe('an accepted command', () => {
  it.each<[ActionRecord, Outcome]>([
    [record('executed'), { kind: 'executed' }],
    [record('failed'), { kind: 'failed' }],
    [record('pending_approval'), { kind: 'pending_approval' }],
    [record('executing'), { kind: 'executing' }],
    [
      record('denied', { denialReason: 'unknown_target' }),
      { kind: 'denied', reason: 'unknown_target' },
    ],
    [record('rejected'), { kind: 'not_executed', status: 'rejected' }],
    [record('expired'), { kind: 'not_executed', status: 'expired' }],
  ])('says what the server recorded: $status', async (stored, outcome) => {
    const { ports, calls } = fakes({ requestAction: () => Promise.resolve({ action: stored }) });

    await expect(sendCommand(ports, action)).resolves.toEqual(outcome);
    expect(calls).toEqual([['requestAction', body]]);
  });

  it('starts the agent with the same interaction', async () => {
    const { ports, calls } = fakes({ sendInteraction: () => Promise.resolve({}) });

    await expect(sendCommand(ports, card)).resolves.toEqual({ kind: 'agent_started' });
    expect(calls).toEqual([['sendInteraction', interaction]]);
  });
});

describe('a refused command', () => {
  const REFUSALS: readonly Outcome[] = [
    { kind: 'unreached' },
    { kind: 'signed_out' },
    { kind: 'forbidden' },
    { kind: 'not_verified' },
    { kind: 'denied', reason: null },
    { kind: 'gone' },
    { kind: 'changed' },
    { kind: 'agent_invalid' },
    { kind: 'result_not_known' },
    { kind: 'unavailable_not_sent' },
    { kind: 'prices_not_set' },
    { kind: 'server_error' },
    { kind: 'rate_limited', wait: 'in a moment' },
    { kind: 'run_cap', reached: { cap: 'daily_runs', opensAt: null } },
  ];

  it.each(REFUSALS)('is returned as it was mapped, without a read: $kind', async (outcome) => {
    for (const request of [action, card]) {
      const { ports, calls } = failingWith(outcome);

      await expect(sendCommand(ports, request)).resolves.toEqual(outcome);
      expect(calls.map(([name]) => name)).toEqual([
        request.route === 'action' ? 'requestAction' : 'sendInteraction',
        'errorOutcome',
      ]);
    }
  });

  it.each([action, card])('is mapped from its own error and route: $route', async (request) => {
    const { ports, calls } = failingWith({ kind: 'gone' });

    await sendCommand(ports, request);

    expect(calls[1]).toEqual(['errorOutcome', FAILURE, request.route]);
    expect(calls[1]?.[1]).toBe(FAILURE);
  });
});

describe('a conflict', () => {
  it.each<[string, SessionActionsResponse, Outcome]>([
    ['another revision', listed(null, 4), { kind: 'stale' }],
    ['a closed case', listed('case_closed'), { kind: 'closed' }],
    ['an action already requested', listed('already_requested'), { kind: 'taken' }],
    ['an offer that is still open', listed(null), { kind: 'key_reused' }],
  ])('of an action is explained by %s', async (_what, fresh, outcome) => {
    const { ports } = failingWith('conflict', { readActions: () => Promise.resolve(fresh) });

    await expect(sendCommand(ports, action)).resolves.toEqual(outcome);
  });

  it.each([
    ['another revision', snapshot(1, null, { surface: surface(4) }), 'stale'],
    ['an active run', snapshot(1, 'gathering', { surface: surface(3) }), 'agent_busy'],
    ['nothing that waits', snapshot(1, null, { surface: surface(3) }), 'agent_refused'],
  ] as const)('of an agent card is explained by %s', async (_what, fresh, kind) => {
    const { ports } = failingWith('conflict', { readSnapshot: () => Promise.resolve(fresh) });

    await expect(sendCommand(ports, card)).resolves.toEqual({ kind });
  });

  it.each([
    [action, 'key_reused'],
    [card, 'agent_refused'],
  ] as const)('keeps its result when the second read fails: $route', async (request, kind) => {
    const { ports } = failingWith('conflict', { readActions: fail, readSnapshot: fail });

    await expect(sendCommand(ports, request)).resolves.toEqual({ kind });
  });

  it.each([
    [action, ['requestAction', 'errorOutcome', 'readActions']],
    [card, ['sendInteraction', 'errorOutcome', 'readSnapshot']],
  ] as const)('reads once and never sends again: $route', async (request, order) => {
    const { ports, calls } = failingWith('conflict', {
      readActions: () => Promise.resolve(listed(null)),
      readSnapshot: () => Promise.resolve(snapshot(1)),
    });

    await sendCommand(ports, request);

    expect(calls.map(([name]) => name)).toEqual(order);
  });
});

describe('the words of a reject', () => {
  it('say that the reason was recorded', async () => {
    const { ports } = fakes({ sendInteraction: () => Promise.resolve({}) });

    await expect(sendCommand(ports, reject)).resolves.toEqual({ kind: 'reject_recorded' });
  });

  it('say that the agent is still working', async () => {
    const busy = snapshot(1, 'gathering', { surface: surface(3) });
    const { ports } = failingWith('conflict', { readSnapshot: () => Promise.resolve(busy) });

    await expect(sendCommand(ports, reject)).resolves.toEqual({ kind: 'reject_busy' });
  });

  it('differ for a forbidden one, and stay for any other answer', async () => {
    const forbidden = failingWith({ kind: 'forbidden' });
    const gone = failingWith({ kind: 'gone' });

    await expect(sendCommand(forbidden.ports, reject)).resolves.toEqual({
      kind: 'reject_forbidden',
    });
    await expect(sendCommand(gone.ports, reject)).resolves.toEqual({ kind: 'gone' });
  });

  it('are not used for another event of the agent', async () => {
    const { ports } = failingWith({ kind: 'forbidden' });

    await expect(sendCommand(ports, card)).resolves.toEqual({ kind: 'forbidden' });
  });
});
