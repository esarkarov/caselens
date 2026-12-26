import type { Page } from '@playwright/test';

interface SnapshotBody {
  readonly activity: readonly {
    readonly event: { readonly type: string; readonly payload: Record<string, unknown> };
  }[];
}

const STUBS: Readonly<Record<string, Record<string, unknown>>> = {
  getCase: { cutColumns: ['customerMessage'] },
  getShipmentEvents: { rowCount: 21, previewRows: 20 },
};

/**
 * Lookups that no seeded case has, in what this page reads: 21 shipment events, of which the agent
 * got 20, and a customer's message that was cut.
 */
export async function stubLookups(page: Page): Promise<void> {
  await page.route('**/api/v1/sessions/*/snapshot', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as SnapshotBody;
    for (const { event } of body.activity) {
      if (event.type === 'tool.finished') {
        Object.assign(event.payload, STUBS[String(event.payload.tool)]);
      }
    }
    await route.fulfill({ response, json: body });
  });
}
