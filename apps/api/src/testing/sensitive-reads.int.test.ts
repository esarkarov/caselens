import { createFakeRunner } from '@caselens/agent';
import { ActionResponse, type Role } from '@caselens/contracts';
import type { FixtureBusinessData } from '@caselens/fixtures';
import { auditLog, cases, eq, sql } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { API_PREFIX } from '../platform/http';
import {
  HARBOR,
  actionBody,
  draftCard,
  offerSession,
  orderLike,
  refundCard,
} from './action-support';
import { captureLogs, createAgentBed, type AgentBed, type LogCapture } from './agent-support';
import { serve, type Api } from './api-support';

const FREE_TEXT = 'The customer wrote: please refund me twice';
const CLOSED_ORDER = 'ORD-READS-CLOSED';

describe('reads and closed-case refusals are logged, not audited (ADR 0014, D3)', () => {
  let bed: AgentBed;
  let api: Api;
  let logs: LogCapture;

  const auditRows = async () => {
    const [row] = await bed.harness.database.db
      .select({ rows: sql<number>`count(*)::int` })
      .from(auditLog)
      .where(eq(auditLog.organizationId, bed.tenant.organizationId));
    return row?.rows ?? 0;
  };

  const linesFor = (requestId: unknown) =>
    logs.lines.filter((line) => line['requestId'] === requestId);

  beforeAll(async () => {
    bed = await createAgentBed();
    logs = captureLogs();
    const businessData: Record<string, FixtureBusinessData> = {
      [bed.slug]: { ...HARBOR, orders: [...HARBOR.orders, orderLike(CLOSED_ORDER)] },
    };
    api = await serve(bed, createFakeRunner(), { logs, runtimeOptions: { businessData } });
  });

  afterAll(async () => {
    await api.close();
    await bed.close();
  });

  it.each<[string, Role, (sessionId: string) => string, string]>([
    [
      'the organization audit',
      'manager',
      () => `/audit?type=${encodeURIComponent(FREE_TEXT)}`,
      'GET /api/v1/audit',
    ],
    [
      'the audit of a case',
      'tier2',
      (id) => `/sessions/${id}/audit?limit=5`,
      'GET /api/v1/sessions/:id/audit',
    ],
    [
      'the log, which the replay reads',
      'tier2',
      (id) => `/sessions/${id}/log`,
      'GET /api/v1/sessions/:id/log',
    ],
    ['usage', 'manager', () => '/usage?from=2026-12-01&to=2026-12-08', 'GET /api/v1/usage'],
  ])('writes one line for a read of %s, and no audit row', async (_name, role, path, route) => {
    const { sessionId } = await bed.newCase('HG-1001');
    const cookie = await api.cookie(role);
    const before = await auditRows();

    const response = await api.get(`${API_PREFIX}${path(sessionId)}`, cookie);

    expect(response.statusCode, response.body).toBe(200);
    const requestId = response.headers['x-request-id'];
    const reads = linesFor(requestId).filter((line) => line['msg'] === 'sensitive read');
    expect(reads).toEqual([
      expect.objectContaining({
        requestId,
        organizationId: bed.tenant.organizationId,
        userId: bed.tenant.users[role].id,
        route,
      }),
    ]);
    const logged = JSON.stringify(linesFor(requestId));
    for (const planted of ['refund me twice', encodeURIComponent(FREE_TEXT), '?']) {
      expect(logged).not.toContain(planted);
    }
    expect(await auditRows()).toBe(before);
  });

  it('writes no read line for a refused read', async () => {
    const response = await api.get(`${API_PREFIX}/audit`, await api.cookie('tier1'));

    expect(response.statusCode).toBe(403);
    const lines = linesFor(response.headers['x-request-id']);
    expect(lines.map((line) => line['msg'])).not.toContain('sensitive read');
  });

  it('logs an action request on a closed case and audits nothing', async () => {
    const card = draftCard('note', 'addNote', 'Closing notes.');
    const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1001', { note: card });
    await bed.harness.database.db
      .update(cases)
      .set({ status: 'closed' })
      .where(eq(cases.id, caseId));
    const cookie = await api.cookie('tier2');
    const before = await auditRows();

    const response = await api.post(
      `${API_PREFIX}/sessions/${sessionId}/actions`,
      cookie,
      actionBody('note', card, rev),
    );

    expect(response.statusCode).toBe(409);
    expect(linesFor(response.headers['x-request-id'])).toContainEqual(
      expect.objectContaining({ msg: 'action request refused: the case is closed', sessionId }),
    );
    expect(await auditRows()).toBe(before);
  });

  it('logs an approval decision on a closed case and audits nothing', async () => {
    const card = refundCard(5_700, CLOSED_ORDER);
    const { caseId, sessionId, rev } = await offerSession(bed, api, 'HG-1002', { refund: card });
    const { db } = bed.harness.database;
    await db
      .update(cases)
      .set({ orderRef: CLOSED_ORDER, assigneeUserId: bed.tenant.users.tier1.id })
      .where(eq(cases.id, caseId));
    const requested = await api.post(
      `${API_PREFIX}/sessions/${sessionId}/actions`,
      await api.cookie('tier1'),
      actionBody('refund', card, rev),
    );
    expect(requested.statusCode, requested.body).toBe(202);
    const approvalId = ActionResponse.parse(requested.json()).action.approval?.id;
    await db.update(cases).set({ status: 'closed' }).where(eq(cases.id, caseId));
    const cookie = await api.cookie('manager');
    const before = await auditRows();

    const response = await api.post(
      `${API_PREFIX}/approvals/${String(approvalId)}/decision`,
      cookie,
      { decision: 'approve' },
    );

    expect(response.statusCode).toBe(409);
    expect(linesFor(response.headers['x-request-id'])).toContainEqual(
      expect.objectContaining({ msg: 'approval decision refused: the case is closed' }),
    );
    expect(await auditRows()).toBe(before);
  });
});
