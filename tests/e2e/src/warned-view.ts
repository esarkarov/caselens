import type { Page } from '@playwright/test';

export const WARNING = 'The promised date fell on a public holiday in the region of the hub.';

interface SnapshotBody {
  readonly surface: {
    readonly root: string;
    readonly elements: Record<string, { children?: string[] } & Record<string, unknown>>;
  } | null;
}

/**
 * Adds a warning at the end of the stored view, after its actions, in what this page reads. No
 * scripted scenario of the fake agent has one. The server's revision stays, so actions still work.
 */
export async function addWarning(page: Page): Promise<void> {
  await page.route('**/api/v1/sessions/*/snapshot', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as SnapshotBody;
    if (body.surface !== null) {
      const { root, elements } = body.surface;
      elements['late-warning'] = {
        id: 'late-warning',
        type: 'Text',
        v: 1,
        props: { text: WARNING, tone: 'warning', size: 'md' },
      };
      elements[root]?.children?.push('late-warning');
    }
    await route.fulfill({ response, json: body });
  });
}
