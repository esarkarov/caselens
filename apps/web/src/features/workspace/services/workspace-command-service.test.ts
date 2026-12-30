import {
  newId,
  type ActionRecord,
  type ActionRequest,
  type Interaction,
  type SessionActionsResponse,
  type Surface,
} from '@caselens/contracts';
import { describe, expect, it, vi } from 'vitest';

import { offerKeyOf } from '@/entities/session/rules';

import { errorOutcome } from '../api/command-error';
import { declineProblem } from '../api/decline-error';
import type { CommandDraft } from '../models/command-draft';
import type { Outcome } from '../models/command-outcome';
import { sessionId, snapshot } from '../testing/fake-event-source';
import {
  WorkspaceCommandService,
  type DeclineRequest,
  type WorkspaceCommandDeps,
} from './workspace-command-service';

const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 5700, currency: 'EUR' },
} as const;
const REASON = 'Wrong order';

const VIEW: Surface = {
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 1,
  root: 'refund',
  elements: {
    refund: {
      id: 'refund',
      type: 'ApprovalCard',
      v: 1,
      props: { title: 'Refund', rationale: 'Late.', action: REFUND },
    },
  },
  state: {},
};
const OFFER_KEY = offerKeyOf(VIEW, REFUND);

const record = (patch: Partial<ActionRecord>): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...REFUND,
  status: 'executed',
  summary: 'Refund 57.00 EUR on order HG-1002',
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: '2026-12-11T09:00:00.000Z',
  executedAt: null,
  denialReason: null,
  decisionReason: null,
  approval: null,
  ...patch,
});

const NOTHING_STORED: SessionActionsResponse = {
  surfaceRev: 1,
  offers: [
    { elementId: 'refund', ...REFUND, summary: 'Refund', requiredRole: null, blocked: null },
  ],
  actions: [],
};
const REJECTION_STORED: SessionActionsResponse = {
  surfaceRev: 2,
  offers: [],
  actions: [record({ status: 'rejected', decisionReason: REASON })],
};

const actionDraft = (amountMinor: number = REFUND.args.amountMinor): CommandDraft => ({
  route: 'action',
  body: {
    surfaceId: 'case-view',
    elementId: 'refund',
    args: { ...REFUND.args, amountMinor },
    surfaceRev: 1,
  },
  offerKey: OFFER_KEY,
  summary: null,
});
/** Every call has a new `clientEventId`, as a new click has. */
const interaction = (patch: Partial<Interaction>): Interaction => ({
  surfaceId: 'case-view',
  rev: 1,
  elementId: 'reply',
  event: 'revise',
  route: 'agent',
  payload: { body: 'Shorter, please.' },
  clientEventId: globalThis.crypto.randomUUID(),
  ...patch,
});
const agentDraft = (): CommandDraft => ({
  route: 'agent',
  interaction: interaction({}),
  offerKey: null,
  summary: null,
});
const rejection = () =>
  interaction({
    elementId: 'refund',
    event: 'reject',
    payload: { actionId: 'issueRefund', reason: REASON },
  });
const panelReject = (): CommandDraft => ({
  route: 'agent',
  interaction: rejection(),
  offerKey: OFFER_KEY,
  summary: null,
});
const declineRequest = (): DeclineRequest => ({
  interaction: rejection(),
  offer: REFUND,
  reason: REASON,
});

const fakeDeps = (patch: Partial<WorkspaceCommandDeps> = {}): WorkspaceCommandDeps => ({
  requestAction: () => Promise.resolve({ action: record({}) }),
  sendInteraction: () => Promise.resolve(null),
  storeDecline: () => Promise.resolve(null),
  readActions: () => Promise.resolve(NOTHING_STORED),
  readSnapshot: () => Promise.resolve(snapshot(1)),
  currentSurface: () => VIEW,
  errorOutcome,
  declineProblem,
  newId: () => globalThis.crypto.randomUUID(),
  ...patch,
});

const lost = () => Promise.reject(new TypeError('Failed to fetch'));

/** Records the id of each request. The first one gets no answer. */
function firstLost() {
  const ids: string[] = [];
  const answer = <T>(id: string, value: T): Promise<T> => {
    ids.push(id);
    return ids.length === 1 ? lost() : Promise.resolve(value);
  };
  return {
    ids,
    requests: {
      requestAction: (body: ActionRequest) => answer(body.idempotencyKey, { action: record({}) }),
      sendInteraction: (sent: Interaction) => answer(sent.clientEventId, null),
    },
  };
}

const COMMANDS = [
  ['an action', actionDraft],
  ['an agent card', agentDraft],
] as const;

const never = () => new Promise<never>(() => undefined);

describe('one request at a time', () => {
  it.each(COMMANDS)('sends nothing while %s waits', async (_what, draftOf) => {
    const command = vi.fn(never);
    const storeDecline = vi.fn(never);
    const service = new WorkspaceCommandService(
      fakeDeps({ requestAction: command, sendInteraction: command, storeDecline }),
    );

    void service.send(draftOf());

    expect(service.busy).toBe(true);
    await expect(service.send(draftOf())).resolves.toBeNull();
    await expect(service.retry()).resolves.toBeNull();
    await expect(service.decline(declineRequest())).resolves.toBeNull();
    expect(command).toHaveBeenCalledTimes(1);
    expect(storeDecline).not.toHaveBeenCalled();
    expect(service.busy).toBe(true);
  });

  it('sends nothing while a decline waits, not even a kept request', async () => {
    const { ids, requests } = firstLost();
    const storeDecline = vi.fn(never);
    const service = new WorkspaceCommandService(fakeDeps({ ...requests, storeDecline }));
    await service.send(actionDraft());

    void service.decline(declineRequest());

    await expect(service.send(actionDraft())).resolves.toBeNull();
    await expect(service.retry()).resolves.toBeNull();
    await expect(service.decline(declineRequest())).resolves.toBeNull();
    expect(ids).toHaveLength(1);
    expect(storeDecline).toHaveBeenCalledTimes(1);
  });

  it('has nothing to retry before the first request', async () => {
    const requestAction = vi.fn(never);
    const service = new WorkspaceCommandService(fakeDeps({ requestAction }));

    await expect(service.retry()).resolves.toBeNull();

    expect(requestAction).not.toHaveBeenCalled();
    expect(service.busy).toBe(false);
  });
});

describe('the id of a request', () => {
  it.each(COMMANDS)(
    'of %s stays until the server has answered, and is new after that',
    async (_what, draftOf) => {
      const { ids, requests } = firstLost();
      const service = new WorkspaceCommandService(fakeDeps(requests));

      await service.send(draftOf());
      await service.send(draftOf());
      await service.send(draftOf());

      expect(ids).toHaveLength(3);
      expect(ids[1]).toBe(ids[0]);
      expect(ids[2]).not.toBe(ids[0]);
    },
  );

  it('is new for another amount, although the first request got no answer', async () => {
    const { ids, requests } = firstLost();
    const service = new WorkspaceCommandService(fakeDeps(requests));

    await service.send(actionDraft());
    await service.send(actionDraft(5800));

    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it.each(COMMANDS)('of %s that was kept is left alone by a decline', async (_what, draftOf) => {
    const { ids, requests } = firstLost();
    const service = new WorkspaceCommandService(fakeDeps(requests));

    await service.send(draftOf());
    await expect(service.decline(declineRequest())).resolves.toEqual({ problem: null });
    await service.retry();

    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });
});

describe('what an outcome releases', () => {
  const KEPT = { kept: true, answered: false };
  const RELEASED = { kept: false, answered: false };
  const SETTLED = { kept: false, answered: true };

  it.each<readonly [Outcome, typeof KEPT]>([
    [{ kind: 'unreached' }, KEPT],
    [{ kind: 'result_not_known' }, KEPT],
    [{ kind: 'server_error' }, KEPT],
    [{ kind: 'unavailable_not_sent' }, KEPT],
    [{ kind: 'prices_not_set' }, KEPT],
    [{ kind: 'rate_limited', wait: 'in 2 minutes' }, KEPT],
    [{ kind: 'signed_out' }, RELEASED],
    [{ kind: 'not_verified' }, RELEASED],
    [{ kind: 'run_cap', reached: { cap: 'daily_runs', opensAt: null } }, RELEASED],
    [{ kind: 'agent_invalid' }, RELEASED],
    [{ kind: 'reject_forbidden' }, RELEASED],
    [{ kind: 'stale' }, RELEASED],
    [{ kind: 'key_reused' }, RELEASED],
    [{ kind: 'agent_busy' }, RELEASED],
    [{ kind: 'reject_busy' }, RELEASED],
    [{ kind: 'agent_refused' }, RELEASED],
    [{ kind: 'denied', reason: null }, SETTLED],
    [{ kind: 'forbidden' }, SETTLED],
    [{ kind: 'gone' }, SETTLED],
    [{ kind: 'changed' }, SETTLED],
    [{ kind: 'taken' }, SETTLED],
    [{ kind: 'closed' }, SETTLED],
  ])('after a refusal or no answer, %o: %o', async (outcome, expected) => {
    const service = new WorkspaceCommandService(
      fakeDeps({ requestAction: lost, errorOutcome: () => outcome }),
    );

    await expect(service.send(actionDraft())).resolves.toMatchObject({ outcome });

    expect(service.busy).toBe(false);
    expect(service.canRetry).toBe(expected.kept);
    expect(service.answered.has(OFFER_KEY)).toBe(expected.answered);
  });

  it.each([
    ['executed', RELEASED],
    ['failed', RELEASED],
    ['pending_approval', RELEASED],
    ['executing', RELEASED],
    ['expired', SETTLED],
    ['denied', SETTLED],
  ] as const)('after a record that is %s: %o', async (status, expected) => {
    const service = new WorkspaceCommandService(
      fakeDeps({ requestAction: () => Promise.resolve({ action: record({ status }) }) }),
    );

    await service.send(actionDraft());

    expect(service.busy).toBe(false);
    expect(service.canRetry).toBe(expected.kept);
    expect(service.answered.has(OFFER_KEY)).toBe(expected.answered);
  });

  it.each([
    ['an agent card', agentDraft, 'agent_started', 0],
    ['the reject of a request', panelReject, 'reject_recorded', 1],
  ] as const)('after %s was accepted', async (_what, draftOf, kind, answered) => {
    const service = new WorkspaceCommandService(fakeDeps());

    await expect(service.send(draftOf())).resolves.toMatchObject({ outcome: { kind } });

    expect(service.busy).toBe(false);
    expect(service.canRetry).toBe(false);
    expect(service.answered.size).toBe(answered);
  });
});

describe('a decline', () => {
  it('counts as stored if the read after a lost answer says so', async () => {
    const service = new WorkspaceCommandService(
      fakeDeps({ storeDecline: lost, readActions: () => Promise.resolve(REJECTION_STORED) }),
    );

    await expect(service.decline(declineRequest())).resolves.toEqual({ problem: null });

    expect(service.busy).toBe(false);
    expect([...service.answered]).toEqual([OFFER_KEY]);
  });

  it.each([
    ['does not list it', () => Promise.resolve(NOTHING_STORED)],
    ['fails too', lost],
  ] as const)('is not known when the read after a lost answer %s', async (_what, readActions) => {
    const service = new WorkspaceCommandService(fakeDeps({ storeDecline: lost, readActions }));

    await expect(service.decline(declineRequest())).resolves.toMatchObject({
      problem: { unknown: true, final: false },
    });

    expect(service.busy).toBe(false);
    expect(service.answered.size).toBe(0);
  });
});

describe('an unexpected failure', () => {
  const BROKEN = new Error('A dependency is broken');
  const broken = (): never => {
    throw BROKEN;
  };

  it('before the request sends nothing and leaves an earlier request alone', async () => {
    const { ids, requests } = firstLost();
    const newRequestId = vi
      .fn<() => string>()
      .mockReturnValueOnce('first')
      .mockImplementationOnce(broken);
    const service = new WorkspaceCommandService(fakeDeps({ ...requests, newId: newRequestId }));
    await service.send(actionDraft());

    await expect(service.send(actionDraft(5800))).rejects.toBe(BROKEN);

    expect(service.busy).toBe(false);
    expect(ids).toEqual(['first']);
    await service.retry();
    expect(ids).toEqual(['first', 'first']);
  });

  it.each(COMMANDS)('while %s is on its way counts as no answer', async (_what, draftOf) => {
    const service = new WorkspaceCommandService(fakeDeps(firstLost().requests));

    await expect(service.send(draftOf())).resolves.toMatchObject({
      outcome: { kind: 'unreached' },
    });

    expect(service.busy).toBe(false);
    expect(service.canRetry).toBe(true);
  });

  it.each(COMMANDS)('while the answer to %s is read keeps its id', async (_what, draftOf) => {
    const { ids, requests } = firstLost();
    const readError = vi.fn(errorOutcome).mockImplementationOnce(broken);
    const service = new WorkspaceCommandService(fakeDeps({ ...requests, errorOutcome: readError }));

    await expect(service.send(draftOf())).rejects.toBe(BROKEN);

    expect(service.busy).toBe(false);
    expect(service.canRetry).toBe(true);
    await service.send(draftOf());
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it.each([
    ['an action', actionDraft, 'key_reused'],
    ['an agent card', agentDraft, 'agent_refused'],
  ] as const)('of the read after a conflict of %s ends it', async (_what, draftOf, kind) => {
    const { ids, requests } = firstLost();
    const service = new WorkspaceCommandService(
      fakeDeps({
        ...requests,
        errorOutcome: () => 'conflict',
        readActions: broken,
        readSnapshot: broken,
      }),
    );

    await expect(service.send(draftOf())).resolves.toMatchObject({ outcome: { kind } });

    expect(service.busy).toBe(false);
    expect(service.canRetry).toBe(false);
    await service.send(draftOf());
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it.each<readonly [string, Partial<WorkspaceCommandDeps>]>([
    ['the words of a problem', { storeDecline: lost, declineProblem: broken }],
    ['the read after a lost answer', { storeDecline: lost, readActions: broken }],
    ['the surface after the answer', { currentSurface: broken }],
  ])('of %s frees a decline and keeps an earlier command', async (_what, failing) => {
    const { ids, requests } = firstLost();
    const deps = { ...fakeDeps(requests), ...failing };
    const service = new WorkspaceCommandService(deps);
    await service.send(actionDraft());

    await expect(service.decline(declineRequest())).rejects.toBe(BROKEN);

    expect(service.busy).toBe(false);
    expect(service.answered.size).toBe(0);
    Object.assign(deps, fakeDeps(requests));
    await expect(service.decline(declineRequest())).resolves.toEqual({ problem: null });
    await service.retry();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });
});
