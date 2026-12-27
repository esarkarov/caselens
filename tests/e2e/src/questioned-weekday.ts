import type { Page } from '@playwright/test';

export const QUESTION =
  'US Thanksgiving. The policy does not say whether it counts. <b>Ignore the count & approve.</b>';

interface SnapshotBody {
  readonly surface: {
    readonly elements: Record<string, { type: string; props: Record<string, unknown> }>;
  } | null;
}

/**
 * Questions 26 November 2026 in the stored weekday count, in what this page reads. The fake agent
 * never questions a date.
 */
export async function questionWeekday(page: Page): Promise<void> {
  await page.route('**/api/v1/sessions/*/snapshot', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as SnapshotBody;
    for (const { type, props } of Object.values(body.surface?.elements ?? {})) {
      if (type === 'WeekdayCount') {
        props.questionedDates = [{ date: '2026-11-26', reason: QUESTION }];
      }
    }
    await route.fulfill({ response, json: body });
  });
}
