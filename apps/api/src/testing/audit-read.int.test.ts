import { createFakeRunner } from '@caselens/agent';
import {
  ListAuditResponse,
  LogResponse,
  newId,
  type AuditEntry,
  type LogEntry,
  type Role,
} from '@caselens/contracts';
import { and, cases, eq, events } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { API_PREFIX } from '../platform/http';
import { actionBody, offerSession, refundCard } from './action-support';
import { createAgentBed, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';
import { createTenant, type Tenant } from './integration';

type Caller = Role | 'anonymous';
type Target =
  | 'ownLog'
  | 'otherLog'
  | 'foreignLog'
  | 'unknownLog'
  | 'ownAudit'
  | 'otherAudit'
  | 'foreignAudit'
  | 'unknownAudit'
  | 'organizationAudit';

const caseContent = { own: 200, other: 200, outside: 404 };
const statuses = (
  { own, other, outside }: { own: number; other: number; outside: number },
  organizationAudit: number,
): Readonly<Record<Target, number>> => ({
  ownLog: own,
  otherLog: other,
  foreignLog: outside,
  unknownLog: outside,
  ownAudit: own,
  otherAudit: other,
  foreignAudit: outside,
  unknownAudit: outside,
  organizationAudit,
});

/** "own" is assigned to tier1, "other" to nobody. */
const EXPECTED: Readonly<Record<Caller, Readonly<Record<Target, number>>>> = {
  tier1: statuses({ ...caseContent, other: 404 }, 403),
  tier2: statuses(caseContent, 403),
  manager: statuses(caseContent, 200),
  admin: statuses({ own: 403, other: 403, outside: 404 }, 200),
  anonymous: statuses({ own: 401, other: 401, outside: 401 }, 401),
};

const ERROR_CODES: Readonly<Record<number, string>> = {
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
};

type Query = Readonly<Record<string, string | number>>;

const queryOf = (query: Query) => {
  const text = new URLSearchParams(
    Object.entries(query).map(([key, value]) => [key, String(value)]),
  ).toString();
  return text === '' ? '' : `?${text}`;
};

describe('the session log and the audit log, read', () => {
  let bed: AgentBed;
  let api: Api;
  let foreign: Tenant;
  let foreignSessionId: string;
  let own: { caseId: string; sessionId: string };
  let other: { caseId: string; sessionId: string };
  let urls: Record<Target, string>;

  const logUrl = (sessionId: string) => `${API_PREFIX}/sessions/${sessionId}/log`;
  const auditUrl = (sessionId: string) => `${API_PREFIX}/sessions/${sessionId}/audit`;
  const organizationUrl = `${API_PREFIX}/audit`;

  const cookieOf = (caller: Caller, tenant?: Tenant) =>
    caller === 'anonymous' ? Promise.resolve(undefined) : api.cookie(caller, tenant);

  const readLog = async (sessionId: string, query = {}, role: Role = 'tier2') => {
    const response = await api.get(`${logUrl(sessionId)}${queryOf(query)}`, await api.cookie(role));
    expect(response.statusCode, response.body).toBe(200);
    return LogResponse.parse(response.json());
  };

  const readAudit = async (url: string, query = {}, role: Role = 'manager', tenant?: Tenant) => {
    const response = await api.get(`${url}${queryOf(query)}`, await api.cookie(role, tenant));
    expect(response.statusCode, response.body).toBe(200);
    return ListAuditResponse.parse(response.json());
  };

  const everyAuditPage = async (url: string, limit: number, role?: Role, query = {}) => {
    const items: AuditEntry[] = [];
    let cursor: string | null = null;
    do {
      const page: ListAuditResponse = await readAudit(
        url,
        { ...query, limit, ...(cursor === null ? {} : { cursor }) },
        role,
      );
      expect(page.items.length).toBeLessThanOrEqual(limit);
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return items;
  };

  const runOn = async (sessionId: string) => {
    const handle = await api.runtime.runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...question(),
      requestId: 'req-audit-read',
    });
    await handle.done;
    return handle.run.id;
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    api = await serve(bed, createFakeRunner());
    foreign = await createTenant(bed.harness);
    const foreignCase = await bed.newCase('HG-1001', foreign);
    foreignSessionId = foreignCase.sessionId;
    await api.runtime.audit.append(foreign.organizationId, {
      actorUserId: foreign.users.manager.id,
      type: 'foreign.recorded',
      subjectType: 'case',
      subjectId: foreignCase.caseId,
      sessionId: foreignSessionId,
      requestId: 'req-foreign',
    });

    own = await bed.newCase('HG-1001');
    other = await bed.newCase('HG-1001');
    await bed.harness.database.db
      .update(cases)
      .set({ assigneeUserId: bed.tenant.users.tier1.id })
      .where(eq(cases.id, own.caseId));
    await runOn(own.sessionId);
    await runOn(other.sessionId);

    const unknown = newId('session');
    urls = {
      ownLog: logUrl(own.sessionId),
      otherLog: logUrl(other.sessionId),
      foreignLog: logUrl(foreignSessionId),
      unknownLog: logUrl(unknown),
      ownAudit: auditUrl(own.sessionId),
      otherAudit: auditUrl(other.sessionId),
      foreignAudit: auditUrl(foreignSessionId),
      unknownAudit: auditUrl(unknown),
      organizationAudit: organizationUrl,
    };
  });

  afterAll(async () => {
    await api.close();
    await bed.close();
  });

  const cells = (Object.keys(EXPECTED) as Caller[]).flatMap((caller) =>
    (Object.keys(EXPECTED[caller]) as Target[]).map(
      (target) => [caller, target, EXPECTED[caller][target]] as const,
    ),
  );

  it.each(cells)('%s reads %s: %i', async (caller, target, status) => {
    const response = await api.get(urls[target], await cookieOf(caller));

    expect(response.statusCode, response.body).toBe(status);
    if (status >= 400) {
      expect(response.json<{ error: { code: string } }>().error.code).toBe(ERROR_CODES[status]);
    }
  });

  it.each([
    ['log', 'ownLog', 'entries'],
    ['audit of a case', 'ownAudit', 'items'],
    ['audit of the organization', 'organizationAudit', 'items'],
  ] as const)(
    'answers an error rather than send a field the contract leaves out: %s',
    async (_name, target, list) => {
      const extra = { model: 'some-model' };
      const log = { entries: [], nextAfter: null, ...extra };
      const audit = { items: [], nextCursor: null, ...extra };
      const { events: eventsService, auditReader } = api.runtime;
      const spies = [
        vi.spyOn(eventsService, 'readLog').mockResolvedValue(log),
        vi.spyOn(auditReader, 'listForSession').mockResolvedValue(audit),
        vi.spyOn(auditReader, 'listForOrganization').mockResolvedValue(audit),
      ];
      try {
        const response = await api.get(urls[target], await api.cookie('manager'));
        expect(response.statusCode).toBe(500);
        expect(response.body).not.toContain('some-model');
        expect(response.json()).not.toHaveProperty(list);
      } finally {
        for (const spy of spies) spy.mockRestore();
      }
    },
  );

  describe('the log', () => {
    it('shows every stored event in order, with its time', async () => {
      const stored = await bed.eventsOf(own.sessionId);
      const log = await readLog(own.sessionId, {}, 'tier1');

      expect(stored.length).toBeGreaterThan(5);
      expect(log.nextAfter).toBeNull();
      expect(log.entries.map(({ seq, event }) => [seq, event.type])).toEqual(
        stored.map(({ seq, type }) => [seq, type]),
      );
      expect(log.entries.map(({ event }) => event.payload)).toEqual(
        stored.map(({ payload }) => payload),
      );
      expect(Date.parse(log.entries[0]?.createdAt ?? '')).toBeGreaterThan(Date.now() - 600_000);
    });

    it('continues after `nextAfter` without a gap or a repeat', async () => {
      const whole = await readLog(own.sessionId);
      const entries: LogEntry[] = [];
      let after: number | null = 0;
      while (after !== null) {
        const page: LogResponse = await readLog(own.sessionId, { after, limit: 3 });
        expect(page.entries.length).toBeLessThanOrEqual(3);
        entries.push(...page.entries);
        after = page.nextAfter;
      }
      expect(entries).toEqual(whole.entries);
    });

    it('is empty for a session without events and past the last one', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const empty = { entries: [], nextAfter: null };
      expect(await readLog(sessionId)).toEqual(empty);

      const last = (await readLog(own.sessionId)).entries.at(-1)?.seq ?? 0;
      expect(await readLog(own.sessionId, { after: last })).toEqual(empty);
    });

    it('leaves out a stored row that is not a valid event', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await runOn(sessionId);
      const before = await readLog(sessionId);
      const damaged = before.entries[1]?.seq ?? 0;
      await bed.harness.database.db
        .update(events)
        .set({ payload: { note: 'damaged' } })
        .where(and(eq(events.sessionId, sessionId), eq(events.seq, damaged)));

      const log = await readLog(sessionId);
      expect(log.entries.map(({ seq }) => seq)).toEqual(
        before.entries.map(({ seq }) => seq).filter((seq) => seq !== damaged),
      );
    });

    it.each<[Query]>([
      [{ after: -1 }],
      [{ after: 'last' }],
      [{ limit: 0 }],
      [{ limit: 201 }],
      [{ limit: 1.5 }],
      [{ organizationId: 'another' }],
    ])('refuses the query %o', async (query) => {
      const response = await api.get(`${urls.ownLog}${queryOf(query)}`, await api.cookie('tier2'));
      expect(response.statusCode, response.body).toBe(400);
    });

    it('refuses an id that is not a session id', async () => {
      const response = await api.get(logUrl('not-an-id'), await api.cookie('tier2'));
      expect(response.statusCode).toBe(400);
    });
  });

  describe('the audit of one case', () => {
    it('shows its own rows, newest first, with the person who acted', async () => {
      const { items, nextCursor } = await readAudit(urls.ownAudit, {}, 'tier1');

      expect(nextCursor).toBeNull();
      expect(items.map(({ type }) => type)).toEqual(['run.ended', 'run.started']);
      for (const item of items) {
        expect(item).toMatchObject({
          sessionId: own.sessionId,
          caseId: own.caseId,
          requestId: 'req-audit-read',
          subjectType: 'run',
          actor: { userId: bed.tenant.users.tier2.id },
        });
        expect(item.actor?.name).toMatch(/^tier2 /);
      }
      expect(items[0]?.details).toEqual({ status: 'awaiting_user', errorCode: null });
      expect(items[1]?.details).toEqual({});
    });

    it('shows the system as the actor of a row without a user', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const details = { actionRecordId: newId('actionRecord') };
      await api.runtime.audit.append(bed.tenant.organizationId, {
        actorUserId: null,
        type: 'approval.expired',
        subjectType: 'approval',
        subjectId: newId('approval'),
        sessionId,
        requestId: 'approval-expiry',
        details,
      });

      const { items } = await readAudit(auditUrl(sessionId), {}, 'tier2');
      expect(items).toEqual([
        expect.objectContaining({ type: 'approval.expired', actor: null, details }),
      ]);
    });

    it('is empty for a case nobody has worked on', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      expect(await readAudit(auditUrl(sessionId), {}, 'tier2')).toEqual({
        items: [],
        nextCursor: null,
      });
    });

    it('pages through rows written at the same instant without losing one', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const appended: string[] = [];
      await bed.harness.database.db.transaction(async (tx) => {
        for (const subjectId of ['1', '2', '3', '4', '5', '6', '7']) {
          const { id } = await api.runtime.audit.append(
            bed.tenant.organizationId,
            {
              actorUserId: bed.tenant.users.tier2.id,
              type: 'test.recorded',
              subjectType: 'case',
              subjectId,
              sessionId,
              requestId: 'req-same-instant',
            },
            tx,
          );
          appended.push(id);
        }
      });

      const items = await everyAuditPage(auditUrl(sessionId), 3, 'tier2');
      expect(new Set(items.map(({ createdAt }) => createdAt)).size).toBe(1);
      expect(items.map(({ id }) => id).sort()).toEqual(appended.sort());
    });
  });

  describe('the audit of the organization', () => {
    let offered: { caseId: string; sessionId: string };
    let refusedOffer: string;

    beforeAll(async () => {
      const card = refundCard(100);
      const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
      offered = { caseId, sessionId };
      const actionsUrl = `${API_PREFIX}/sessions/${sessionId}/actions`;
      const cookie = await api.cookie('tier2');
      const refused = await api.post(actionsUrl, cookie, actionBody('not-there', card, rev));
      expect(refused.statusCode).toBe(404);
      refusedOffer = 'case-view/not-there';
      const executed = await api.post(actionsUrl, cookie, actionBody('refund', card, rev));
      expect(executed.statusCode, executed.body).toBe(200);
    });

    it('shows a manager the details of every case, and no row of another organization', async () => {
      const items = await everyAuditPage(organizationUrl, 5);
      const ofCase = items.filter(({ sessionId }) => sessionId === offered.sessionId);

      expect(new Set(ofCase.map(({ type }) => type))).toEqual(
        new Set(['action.not_offered', 'action.requested', 'action.executed']),
      );
      expect(ofCase.find(({ type }) => type === 'action.not_offered')).toMatchObject({
        subjectId: refusedOffer,
        details: { reason: 'unknown_element' },
      });
      expect(ofCase.find(({ type }) => type === 'action.executed')).toMatchObject({
        caseId: offered.caseId,
        details: { actionId: 'issueRefund' },
      });
      expect(items.map(({ type }) => type)).not.toContain('foreign.recorded');
      expect(items.map(({ createdAt }) => createdAt)).toEqual(
        items
          .map(({ createdAt }) => createdAt)
          .sort()
          .reverse(),
      );
    });

    it('shows an admin the same rows as metadata only', async () => {
      const query = { sessionId: offered.sessionId };
      const asManager = await readAudit(organizationUrl, query, 'manager');
      const asAdmin = await readAudit(organizationUrl, query, 'admin');

      expect(asManager.items.length).toBeGreaterThan(0);
      expect(asAdmin.items).toEqual(
        asManager.items.map((item) => ({
          ...item,
          details: {},
          subjectId: item.subjectType === 'action_offer' ? 'withheld' : item.subjectId,
        })),
      );
      expect(JSON.stringify(asAdmin)).not.toContain('not-there');
    });

    it('filters by type, actor, session and time', async () => {
      const all = await everyAuditPage(organizationUrl, 100);
      const newest = all[0]?.createdAt ?? '';
      const actor = bed.tenant.users.tier2.id;
      const filters: [Record<string, string>, (entry: AuditEntry) => boolean][] = [
        [{ type: 'action.executed' }, ({ type }) => type === 'action.executed'],
        [{ actor }, (entry) => entry.actor?.userId === actor],
        [{ sessionId: own.sessionId }, ({ sessionId }) => sessionId === own.sessionId],
        [{ from: newest }, ({ createdAt }) => createdAt >= newest],
        [{ to: newest }, ({ createdAt }) => createdAt < newest],
        [
          { type: 'run.started', sessionId: own.sessionId },
          ({ type, sessionId }) => type === 'run.started' && sessionId === own.sessionId,
        ],
      ];
      for (const [query, matches] of filters) {
        const expected = all.filter(matches);
        expect(expected.length, JSON.stringify(query)).toBeGreaterThan(0);
        expect(await everyAuditPage(organizationUrl, 100, 'manager', query)).toEqual(expected);
      }
    });

    it('is empty when nothing matches, another organization’s session included', async () => {
      const empty = { items: [], nextCursor: null };
      for (const query of [
        { type: 'nothing.recorded' },
        { sessionId: foreignSessionId },
        { actor: foreign.users.manager.id },
        { to: '2000-01-01T00:00:00Z' },
      ]) {
        expect(await readAudit(organizationUrl, query)).toEqual(empty);
      }
    });

    it.each<[Query]>([
      [{ limit: 0 }],
      [{ limit: 101 }],
      [{ from: 'yesterday' }],
      [{ to: '2026-12-01' }],
      [{ sessionId: 'not-an-id' }],
      [{ type: 'x'.repeat(65) }],
      [{ cursor: 'not-a-cursor' }],
      [{ organizationId: 'another' }],
    ])('refuses the query %o', async (query) => {
      const response = await api.get(
        `${organizationUrl}${queryOf(query)}`,
        await api.cookie('manager'),
      );
      expect(response.statusCode, response.body).toBe(400);
    });
  });

  describe('a cursor of another organization', () => {
    it.each<[Target, Role]>([
      ['organizationAudit', 'manager'],
      ['organizationAudit', 'admin'],
      ['foreignAudit', 'tier2'],
    ])('is refused by %s for that organization’s %s', async (target, role) => {
      const { nextCursor: cursor } = await readAudit(organizationUrl, { limit: 1 });
      if (cursor === null) throw new Error('Expected a second page');
      const response = await api.get(
        `${urls[target]}${queryOf({ cursor })}`,
        await api.cookie(role, foreign),
      );

      expect(response.statusCode, response.body).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: 'validation_failed', issues: [{ path: '/cursor' }] },
      });
    });

    it('reads only its own rows when the position in it is forged', async () => {
      const forged = Buffer.from(
        JSON.stringify({
          organizationId: foreign.organizationId,
          createdAt: new Date(Date.now() + 60_000).toISOString(),
          id: newId('audit'),
        }),
      ).toString('base64url');
      const { items } = await readAudit(organizationUrl, { cursor: forged }, 'manager', foreign);
      const signIns = items.filter(({ type }) => type === 'auth.signed_in');
      expect(items.filter(({ type }) => type !== 'auth.signed_in').map(({ type }) => type)).toEqual(
        ['foreign.recorded'],
      );
      const foreignUsers = Object.values(foreign.users).map(({ id }) => id);
      for (const entry of signIns) expect(foreignUsers).toContain(entry.actor?.userId);
    });

    it('does not move the log: `after` counts inside one session', async () => {
      const response = await api.get(
        `${logUrl(own.sessionId)}${queryOf({ after: 1 })}`,
        await api.cookie('tier2', foreign),
      );
      expect(response.statusCode).toBe(404);
    });
  });
});
