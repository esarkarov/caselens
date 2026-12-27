import { DatasetId, Surface, SurfacePatch } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { CATALOG_VERSION, COMPONENTS, Timeline, WeekdayCount, catalog } from './catalog';
import { defineComponent } from './define';
import { DATASET_ID, SAMPLE_PROPS, surfaceOf } from './test-surfaces';
import { FieldKey, text } from './tokens';
import { defineCatalog } from './validate';

const issuesOf = (type: string, props: unknown, target = catalog) => {
  const result = target.validateSurface(surfaceOf({ root: { type, props } }));
  return result.ok ? [] : result.issues;
};
const question = (day: number, reason = 'It may be a holiday.') => ({
  date: `2026-11-${String(day)}`,
  reason,
});
const count = (questionedDates?: unknown) =>
  issuesOf('WeekdayCount', { orderDatasetId: DATASET_ID, questionedDates });

describe('WeekdayCount', () => {
  it('needs a reference to a dataset', () => {
    expect(issuesOf('WeekdayCount', { orderDatasetId: DATASET_ID })).toEqual([]);
    expect(issuesOf('WeekdayCount', {})[0]?.path).toBe('/elements/root/props/orderDatasetId');
    expect(issuesOf('WeekdayCount', { orderDatasetId: 'ORD-8F3A21' })).toHaveLength(1);
  });

  it.each([
    ['promisedBy', '2026-11-20'],
    ['deliveredAt', '2026-11-30'],
    ['calendarDaysLate', 10],
    ['weekdaysLate', 6],
    ['weekdaysAfterPromise', ['2026-11-23']],
    ['count', 6],
    ['title', 'Six business days late'],
    ['datasetId', DATASET_ID],
  ])('refuses %s from the model', (key, value) => {
    expect(issuesOf('WeekdayCount', { orderDatasetId: DATASET_ID, [key]: value })).toEqual([
      expect.objectContaining({ path: '/elements/root/props', code: 'unrecognized_keys' }),
    ]);
  });

  it('refuses a weekday name beside a questioned date', () => {
    expect(count([{ ...question(26), weekday: 'Thursday' }])).toEqual([
      expect.objectContaining({ code: 'unrecognized_keys' }),
    ]);
  });

  it('takes 0, 1 and 3 questioned dates, not 4', () => {
    expect(count([])).toEqual([]);
    expect(count([question(26)])).toEqual([]);
    expect(count([question(24), question(25), question(26)])).toEqual([]);
    expect(count([question(23), question(24), question(25), question(26)])).toEqual([
      expect.objectContaining({ path: '/elements/root/props/questionedDates', code: 'too_big' }),
    ]);
  });

  it('refuses a date that appears twice, and says so', () => {
    expect(count([question(26), question(26, 'Another reason.')])).toEqual([
      expect.objectContaining({
        path: '/elements/root/props/questionedDates',
        message: 'Question each date only once',
      }),
    ]);
  });

  it('takes a reason of 160 characters, not of 161 or none', () => {
    expect(count([question(26, 'r'.repeat(160))])).toEqual([]);
    expect(count([question(26, 'r'.repeat(161))])).toHaveLength(1);
    expect(count([question(26, '')])).toHaveLength(1);
  });

  it('refuses a questioned date that is no ISO date', () => {
    for (const date of ['26 November 2026', '2026-11-31', '2026-11-26T00:00:00Z']) {
      expect(count([{ date, reason: 'x' }]), date).toEqual([
        expect.objectContaining({ path: '/elements/root/props/questionedDates/0/date' }),
      ]);
    }
  });
});

describe('Timeline', () => {
  it('takes a reference to the order, and nothing else that is new', () => {
    const props = { ...SAMPLE_PROPS.Timeline, orderDatasetId: DATASET_ID };
    expect(issuesOf('Timeline', props)).toEqual([]);
    expect(issuesOf('Timeline', { ...props, orderDatasetId: 'x' })).toHaveLength(1);
    expect(issuesOf('Timeline', { ...props, promisedBy: '2026-11-20' })).toHaveLength(1);
  });
});

/** The catalogue as it was before GA-4 and GA-5, for a tab or an API of that time. */
const before = defineCatalog(CATALOG_VERSION, [
  ...COMPONENTS.filter((def) => def !== Timeline && def !== WeekdayCount),
  defineComponent({
    type: 'Timeline',
    version: 1,
    group: 'data',
    description: '',
    props: z.strictObject({
      datasetId: DatasetId,
      caption: text(120),
      timeField: FieldKey,
      titleField: FieldKey,
      detailField: FieldKey.optional(),
      order: z.enum(['asc', 'desc']).default('asc'),
      pageSize: z.number().int().min(5).max(50).default(20),
    }),
    children: 'none',
    events: { page: 'data' },
  }),
]);

describe('views and catalogues of before and after', () => {
  const oldView = surfaceOf({ root: { type: 'Timeline', props: SAMPLE_PROPS.Timeline } });
  const newView = surfaceOf({
    root: { type: 'Stack', children: ['scans', 'weekdays'] },
    scans: { type: 'Timeline', props: { ...SAMPLE_PROPS.Timeline, orderDatasetId: DATASET_ID } },
    weekdays: { type: 'WeekdayCount', props: SAMPLE_PROPS.WeekdayCount },
  });

  it('reads a view stored earlier without adding anything to it', () => {
    const [then, now] = [before.validateSurface(oldView), catalog.validateSurface(oldView)];
    expect(now.ok).toBe(true);
    expect(now).toEqual(then);
  });

  it('refuses a new view in the old catalogue, element by element', () => {
    const result = before.validateSurface(newView);
    expect(result.ok ? [] : result.issues.map(({ path, code }) => [path, code])).toEqual([
      ['/elements/scans/props', 'unrecognized_keys'],
      ['/elements/weekdays', 'unknown_component'],
    ]);
  });

  it('keeps the envelope, so an older API and tab can still read a stored new view', () => {
    expect(Surface.safeParse(newView).success).toBe(true);
    const element = { id: 'weekdays', type: 'WeekdayCount', props: SAMPLE_PROPS.WeekdayCount };
    const patch = { surfaceId: 's1', baseRev: 0, ops: [{ op: 'upsert', element }] };
    expect(SurfacePatch.safeParse(patch).success).toBe(true);
  });
});
