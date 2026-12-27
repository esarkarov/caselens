import type { Page } from '@playwright/test';

import { USERS } from './runs-setup';

const DAY_MS = 86_400_000;

/** Cost in micro-units of each person on the seven days of the page; an absent day had no run. */
const WEEK: readonly (readonly (readonly [
  who: keyof typeof USERS,
  costMicros: number | null,
])[])[] = [
  [['tier1', 84_210]],
  [
    ['tier1', 128_052],
    ['tier2', 61_400],
  ],
  [],
  [
    ['tier1', 9_100],
    ['tier2', 3_300],
  ],
  [
    ['tier1', 240_775],
    ['tier2', 118_020],
    ['manager', 40_100],
  ],
  [['tier2', 0]],
  [['tier1', 172_600]],
];

/** Several days of invented usage: every run of the e2e database is of today and costs nothing. */
export async function inventUsage(page: Page): Promise<void> {
  await page.route('**/api/v1/usage?*', async (route) => {
    const from = Date.parse(new URL(route.request().url()).searchParams.get('from') ?? '');
    const rows = WEEK.flatMap((people, index) =>
      people.map(([who, costMicros]) => ({
        userId: who,
        name: USERS[who].name,
        day: new Date(from + index * DAY_MS).toISOString().slice(0, 10),
        runs: 1 + (index % 3),
        inputTokens: 18_400 + index * 1_273,
        outputTokens: 2_150 + index * 311,
        costMicros,
      })),
    );
    const sum = (of: 'runs' | 'inputTokens' | 'outputTokens' | 'costMicros') =>
      rows.reduce((total, row) => total + (row[of] ?? 0), 0);
    await route.fulfill({
      json: {
        rows,
        totals: {
          runs: sum('runs'),
          inputTokens: sum('inputTokens'),
          outputTokens: sum('outputTokens'),
          costMicros: sum('costMicros'),
        },
      },
    });
  });
}
