import { randomUUID } from 'node:crypto';

import { createFakeRunner } from '@caselens/agent';
import { BUSINESS_DATA, ORGANIZATIONS } from '@caselens/fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAgentBed, type AgentBed } from './agent-support';
import { createTenant, type Tenant } from './integration';
import { cases } from '@caselens/db';
import { newId } from '@caselens/contracts';

describe('agent isolation between organizations', () => {
  let bed: AgentBed;
  let other: Tenant;
  let otherSlug: string;
  let runtime: ReturnType<AgentBed['runtime']>;
  let run: { runId: string; sessionId: string; caseId: string };

  const message = () => ({
    content: 'Investigate',
    clientMsgId: randomUUID(),
    requestId: 'req-iso',
  });

  beforeAll(async () => {
    bed = await createAgentBed();
    other = await createTenant(bed.harness);
    const probe = bed.runtime(createFakeRunner());
    otherSlug = (await probe.organizations.getSlug(other.organizationId)) ?? '';
    const pine = BUSINESS_DATA['pine-street'];
    const harbor = BUSINESS_DATA['harbor-goods'];
    if (!pine || !harbor) throw new Error('fixture data missing');
    runtime = bed.runtime(createFakeRunner(), {
      businessData: { [bed.slug]: harbor, [otherSlug]: pine },
    });
    const created = await bed.newCase('HG-1001');
    const handle = await runtime.runs.startRun(bed.principal('tier2'), {
      sessionId: created.sessionId,
      ...message(),
    });
    await handle.done;
    run = { runId: handle.run.id, sessionId: created.sessionId, caseId: created.caseId };
  });

  afterAll(async () => {
    await bed.close();
  });

  describe('case data port', () => {
    it("never returns another organization's case", async () => {
      const port = runtime.caseData.forCase(other.organizationId, run.caseId);

      for (const read of [
        () => port.getCase(),
        () => port.getOrder(),
        () => port.getShipmentEvents(),
        () => port.getCustomerHistory(),
      ]) {
        await expect(read()).rejects.toMatchObject({ code: 'not_found' });
      }
    });

    it("never returns another organization's order even when the case points at it", async () => {
      const harborOrder = ORGANIZATIONS[0]?.cases[0]?.orderRef ?? null;
      const caseId = newId('case');
      await bed.harness.database.db.insert(cases).values({
        id: caseId,
        organizationId: other.organizationId,
        externalRef: `ISO-${caseId.slice(4, 10)}`,
        type: 'late_delivery',
        status: 'open',
        assigneeUserId: null,
        orderRef: harborOrder,
        customerRef: 'CUS-0001',
        subject: 'Points at another tenant order',
      });
      const port = runtime.caseData.forCase(other.organizationId, caseId);

      expect((await port.getOrder()).rows).toEqual([]);
      expect((await port.getShipmentEvents()).rows).toEqual([]);
      expect((await port.getCustomerHistory()).rows).toEqual([]);
      expect((await port.getCase()).rows[0]?.customerMessage).toBeNull();
    });

    it('reads nothing for an organization missing from the data map while others have data', async () => {
      const harborOrder = ORGANIZATIONS[0]?.cases[0]?.orderRef ?? null;
      const caseId = newId('case');
      await bed.harness.database.db.insert(cases).values({
        id: caseId,
        organizationId: other.organizationId,
        externalRef: `ISO-${caseId.slice(4, 10)}`,
        type: 'late_delivery',
        status: 'open',
        assigneeUserId: null,
        orderRef: harborOrder,
        customerRef: 'CUS-0001',
        subject: 'Organization without business data',
      });
      const harbor = BUSINESS_DATA['harbor-goods'];
      if (!harbor) throw new Error('fixture data missing');
      const partial = bed.runtime(createFakeRunner(), { businessData: { [bed.slug]: harbor } });
      const port = partial.caseData.forCase(other.organizationId, caseId);

      expect((await port.getOrder()).rows).toEqual([]);
      expect((await port.getShipmentEvents()).rows).toEqual([]);
      expect((await port.getCustomerHistory()).rows).toEqual([]);
    });

    it('reads nothing for an organization with no business data', async () => {
      const bare = bed.runtime(createFakeRunner(), { businessData: {} });
      const port = bare.caseData.forCase(bed.tenant.organizationId, run.caseId);

      expect((await port.getOrder()).rows).toEqual([]);
      expect((await port.getCase()).rows).toHaveLength(1);
    });
  });

  describe('runs, surfaces, datasets and events', () => {
    it('hides the run from another organization', async () => {
      expect(await runtime.runs.getRun(other.organizationId, run.runId)).toBeNull();
      expect(await runtime.runs.getRun(bed.tenant.organizationId, run.runId)).not.toBeNull();
    });

    it('lets another organization neither cancel nor retry the run', async () => {
      const principal = bed.principal('tier2', other);

      await expect(runtime.runs.cancelRun(principal, run.runId, 'req')).rejects.toMatchObject({
        code: 'not_found',
      });
      await expect(runtime.runs.retryRun(principal, run.runId, 'req')).rejects.toMatchObject({
        code: 'not_found',
      });
    });

    it('lets another organization neither start a run in the session nor see the surface', async () => {
      await expect(
        runtime.runs.startRun(bed.principal('tier2', other), {
          sessionId: run.sessionId,
          ...message(),
        }),
      ).rejects.toMatchObject({ code: 'not_found' });
      expect(await runtime.surfaces.getCurrent(other.organizationId, run.sessionId)).toBeNull();
      expect(
        await runtime.surfaces.getCurrent(bed.tenant.organizationId, run.sessionId),
      ).not.toBeNull();
    });

    it("refuses to write a surface or a dataset into another organization's session", async () => {
      const foreign = { organizationId: other.organizationId, sessionId: run.sessionId };
      const valid = {
        schemaVersion: 1,
        catalogVersion: '2026.12',
        surfaceId: 'case-view',
        rev: 0,
        root: 'root',
        elements: { root: { id: 'root', type: 'Heading', props: { text: 'x' } } },
        state: {},
      };

      await expect(runtime.surfaces.publishSurface(foreign, valid, 'agent')).rejects.toThrow();
      await expect(
        runtime.datasets.createDataset(other.organizationId, {
          sessionId: run.sessionId,
          toolName: 'getCase',
          columns: [],
          rows: [],
        }),
      ).rejects.toMatchObject({ code: 'not_found' });
      expect(await runtime.surfaces.getCurrent(other.organizationId, run.sessionId)).toBeNull();
    });

    it("lists no datasets of another organization's run", async () => {
      expect(
        await runtime.datasets.listForRun(other.organizationId, run.sessionId, run.runId),
      ).toEqual([]);
      expect(
        (await runtime.datasets.listForRun(bed.tenant.organizationId, run.sessionId, run.runId))
          .length,
      ).toBe(5);
    });
  });

  describe('server-bound identifiers', () => {
    it('ignores organization and case ids the model puts in tool arguments', async () => {
      const principal = bed.principal('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const hostile = bed.runtime(createFakeRunner({ scenario: 'tool-failure' }));

      const handle = await hostile.runs.startRun(principal, { sessionId, ...message() });
      const summary = await handle.done;

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'tool_failed' });
      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(rows.datasets).toHaveLength(0);
      expect(rows.toolExecutions[0]).toMatchObject({ status: 'error', errorCode: 'invalid_input' });
    });

    it('stores every dataset of a run under the run, session and organization the server chose', async () => {
      const rows = await bed.rowsOf(run.runId, run.sessionId);

      expect(rows.datasets).toHaveLength(5);
      for (const dataset of rows.datasets) {
        expect(dataset).toMatchObject({
          organizationId: bed.tenant.organizationId,
          sessionId: run.sessionId,
          runId: run.runId,
        });
      }
      expect(rows.run?.organizationId).toBe(bed.tenant.organizationId);
    });
  });
});
