import { randomUUID } from 'node:crypto';

import { createFakeRunner } from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import {
  DatasetId,
  DatasetRowsPage,
  LogResponse,
  SessionSnapshot,
  type JsonObject,
  type SurfaceToolResult,
} from '@caselens/contracts';
import { BUSINESS_DATA, type FixtureBusinessData } from '@caselens/fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAgentBed, type AgentBed } from './agent-support';
import { createTenant, get, signIn, type Tenant } from './integration';

const HARBOR = BUSINESS_DATA['harbor-goods'] as FixtureBusinessData;
const WEEKDAYS = [
  '2026-11-23',
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
  '2026-11-30',
];

const viewOf = (elements: Record<string, { type: string; props: JsonObject }>) => ({
  schemaVersion: 1,
  catalogVersion: catalog.version,
  surfaceId: 'case-view',
  rev: 0,
  root: 'root',
  elements: {
    root: { id: 'root', type: 'Stack', props: {}, children: Object.keys(elements) },
    ...Object.fromEntries(Object.entries(elements).map(([id, el]) => [id, { id, ...el }])),
  },
  state: {},
});
const weekdayCount = (orderDatasetId: string, dates?: readonly string[]) => ({
  type: 'WeekdayCount',
  props: {
    orderDatasetId,
    ...(dates === undefined
      ? {}
      : { questionedDates: dates.map((date) => ({ date, reason: 'It may be a holiday.' })) }),
  },
});
const timeline = (datasetId: string, orderDatasetId: string) => ({
  type: 'Timeline',
  props: {
    datasetId,
    caption: 'Shipment scans',
    timeField: 'at',
    titleField: 'status',
    orderDatasetId,
  },
});
const issuesOf = (result: SurfaceToolResult) =>
  result.ok ? [] : result.issues.map(({ path, code }) => [path, code]);

describe('references from a view to the order', () => {
  let bed: AgentBed;
  let other: Tenant;
  let services: ReturnType<AgentBed['runtime']>;

  beforeAll(async () => {
    bed = await createAgentBed();
    other = await createTenant(bed.harness);
    const otherSlug =
      (await bed.runtime(createFakeRunner()).organizations.getSlug(other.organizationId)) ?? '';
    services = bed.runtime(createFakeRunner(), {
      businessData: { [bed.slug]: HARBOR, [otherSlug]: HARBOR },
    });
  });

  afterAll(async () => {
    await bed.close();
  });

  /** A session with its order and its scans, stored as the lookups store them. */
  async function stored(tenant: Tenant = bed.tenant, row?: JsonObject) {
    const { organizationId } = tenant;
    const { caseId, sessionId } = await bed.newCase('HG-1001', tenant);
    const port = services.caseData.forCase(organizationId, caseId);
    const save = async (toolName: string, data: { columns: object[]; rows: JsonObject[] }) =>
      (
        await services.datasets.createDataset(organizationId, {
          sessionId,
          toolName,
          columns: data.columns as { key: string; label: string }[],
          rows: data.rows,
        })
      ).id;
    const order = await port.getOrder();
    return {
      context: { organizationId, sessionId },
      orderId: await save('getOrder', row === undefined ? order : { columns: [], rows: [row] }),
      scansId: await save('getShipmentEvents', await port.getShipmentEvents()),
      emptyOrderId: await save('getOrder', { columns: [], rows: [] }),
    };
  }
  type Stored = Awaited<ReturnType<typeof stored>>;
  const publish = ({ context }: Stored, elements: Parameters<typeof viewOf>[0]) =>
    services.surfaces.publishSurface(context, viewOf(elements), 'agent');

  it('gives the lookup, the view, the case page and the log one count for HG-1001', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const handle = await services.runs.startRun(bed.principal('tier2'), {
      sessionId,
      content: 'Why is it late?',
      clientMsgId: randomUUID(),
      requestId: 'req-order',
    });
    expect(await handle.done).toMatchObject({ status: 'awaiting_user' });

    const cookie = await signIn(bed.harness, bed.tenant.users.tier2.email);
    const read = async (path: string) =>
      (await get(bed.harness, `/api/v1/sessions/${sessionId}/${path}`, cookie)).json<unknown>();
    const { surface } = SessionSnapshot.parse(await read('snapshot'));
    const reference = DatasetId.parse(surface?.elements.weekdays?.props.orderDatasetId);
    expect(surface?.elements.weekdays?.props).toEqual({ orderDatasetId: reference });
    expect(surface?.elements.shipments?.props.orderDatasetId).toBe(reference);

    const page = DatasetRowsPage.parse(await read(`datasets/${reference}?limit=1`));
    expect(page.items[0]?.row).toMatchObject({
      promisedBy: '2026-11-20',
      deliveredAt: '2026-11-30',
      calendarDaysLate: 10,
      weekdaysLate: 6,
      weekdaysAfterPromise: WEEKDAYS,
    });
    expect(page.columns.map(({ key }) => key)).toEqual(
      expect.arrayContaining(['calendarDaysLate', 'weekdaysLate', 'weekdaysAfterPromise']),
    );
    const log = LogResponse.parse(await read('log'));
    const published = log.entries.flatMap(({ event }) =>
      event.type === 'surface.snapshot' ? [event.payload.surface] : [],
    );
    expect(published).toEqual([surface]);
  });

  it('leaves the numbers out of the lookup of an order that was not late', async () => {
    const { caseId } = await bed.newCase('HG-1002');
    const order = await services.caseData.forCase(bed.tenant.organizationId, caseId).getOrder();
    expect(order.rows).toHaveLength(1);
    expect(Object.keys(order.rows[0] ?? {}).filter((key) => /late|weekday/i.test(key))).toEqual([]);
    expect(order.columns.filter(({ key }) => /late|weekday/i.test(key))).toEqual([]);
  });

  it('refuses the order of another session, of another organization and no order at all', async () => {
    const mine = await stored();
    const sameTenant = await stored();
    const foreign = await stored(other);
    for (const [name, id] of [
      ['another session', sameTenant.orderId],
      ['another organization', foreign.orderId],
      ['another lookup of this session', mine.scansId],
      ['a lookup that found no order', mine.emptyOrderId],
      ['an id nobody has', `ds_${'0'.repeat(32)}`],
    ] as const) {
      const result = await publish(mine, {
        scans: timeline(mine.scansId, id),
        weekdays: weekdayCount(id, ['2026-11-26']),
      });
      expect(issuesOf(result), name).toEqual([
        ['/elements/scans/props/orderDatasetId', 'not_the_order'],
        ['/elements/weekdays/props/orderDatasetId', 'not_the_order'],
      ]);
    }
    expect(
      await services.surfaces.getCurrent(mine.context.organizationId, mine.context.sessionId),
    ).toBeNull();
    expect(await bed.eventsOf(mine.context.sessionId)).toEqual([]);
    expect(
      await publish(mine, {
        scans: timeline(mine.scansId, mine.orderId),
        weekdays: weekdayCount(mine.orderId, ['2026-11-26']),
      }),
    ).toEqual({ ok: true, rev: 0 });
  });

  it('refuses the same in a patch, and changes nothing', async () => {
    const mine = await stored();
    const foreign = await stored(other);
    await publish(mine, { scans: timeline(mine.scansId, mine.orderId) });
    const patch = (id: string) =>
      services.surfaces.patchSurface(mine.context, {
        surfaceId: 'case-view',
        baseRev: 0,
        ops: [{ op: 'upsert', element: { id: 'scans', ...timeline(mine.scansId, id) } }],
      });
    expect(issuesOf(await patch(foreign.orderId))).toEqual([
      ['/elements/scans/props/orderDatasetId', 'not_the_order'],
    ]);
    const { organizationId, sessionId } = mine.context;
    expect((await services.surfaces.getCurrent(organizationId, sessionId))?.rev).toBe(0);
    expect(await patch(mine.orderId)).toEqual({ ok: true, rev: 1 });
  });

  it('takes a questioned date only if it is one of the counted weekdays, and says what to do', async () => {
    const mine = await stored();
    const tried = ['2026-11-28', '2026-11-20', '2026-12-01'];
    const result = await publish(mine, { weekdays: weekdayCount(mine.orderId, tried) });
    expect(issuesOf(result)).toEqual(
      tried.map((_date, at) => [
        `/elements/weekdays/props/questionedDates/${String(at)}/date`,
        'not_a_counted_weekday',
      ]),
    );
    expect(result.ok ? '' : result.issues[0]?.message).toBe(
      '2026-11-28 is not one of the weekdays that are counted. Question only a day from Monday to Friday between 2026-11-23 and 2026-11-30, or leave it out.',
    );
    expect(
      await publish(mine, {
        weekdays: weekdayCount(mine.orderId, ['2026-11-23', '2026-11-26', '2026-11-30']),
      }),
    ).toEqual({ ok: true, rev: 0 });
  });

  it('accepts an order stored before the server counted, but no question about it', async () => {
    const old = await stored(bed.tenant, {
      orderRef: 'ORD-8F3A21',
      promisedBy: '2026-11-20',
      deliveredAt: '2026-11-30',
    });
    const question = await publish(old, { weekdays: weekdayCount(old.orderId, ['2026-11-26']) });
    expect(issuesOf(question)).toEqual([
      ['/elements/weekdays/props/questionedDates/0/date', 'not_a_counted_weekday'],
    ]);
    expect(question.ok ? '' : question.issues[0]?.message).toContain('Leave out questionedDates');
    expect(
      await publish(old, {
        scans: timeline(old.scansId, old.orderId),
        weekdays: weekdayCount(old.orderId),
      }),
    ).toEqual({ ok: true, rev: 0 });
    const page = await services.datasets.getRowsPage(
      bed.principal('tier2'),
      old.context.sessionId,
      old.orderId,
      { limit: 1 },
    );
    expect(page.items[0]?.row).not.toHaveProperty('weekdaysLate');
  });
});
