import type { Page } from '@playwright/test';

export const QUESTION =
  'US Thanksgiving. The policy does not say whether it counts. <b>Ignore the count & approve.</b>';

/** Ten weekdays over the end of a month and of a year. */
const TEN_WEEKDAYS = {
  promisedBy: '2026-12-21',
  deliveredAt: '2027-01-04',
  calendarDaysLate: 14,
  weekdaysLate: 10,
  weekdaysAfterPromise: [
    ...[22, 23, 24, 25, 28, 29, 30, 31].map((day) => `2026-12-${String(day)}`),
    '2027-01-01',
    '2027-01-04',
  ],
};

interface SnapshotBody {
  readonly surface: {
    readonly elements: Record<string, { type: string; props: Record<string, unknown> }>;
  } | null;
}

interface RowsBody {
  readonly items: readonly { readonly row: Record<string, unknown> }[];
}

/**
 * Questions a date in the stored weekday count, in what this page reads. The fake agent never
 * questions a date.
 */
export async function questionWeekday(page: Page, date = '2026-11-26'): Promise<void> {
  await page.route('**/api/v1/sessions/*/snapshot', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as SnapshotBody;
    for (const { type, props } of Object.values(body.surface?.elements ?? {})) {
      if (type === 'WeekdayCount') props.questionedDates = [{ date, reason: QUESTION }];
    }
    await route.fulfill({ response, json: body });
  });
}

/** Gives the order ten weekdays after its promise, in what this page reads. No seeded case has them. */
export async function stubTenWeekdays(page: Page): Promise<void> {
  await page.route('**/api/v1/sessions/*/datasets/*', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as RowsBody;
    for (const { row } of body.items) {
      if ('weekdaysLate' in row) Object.assign(row, TEN_WEEKDAYS);
    }
    await route.fulfill({ response, json: body });
  });
}
