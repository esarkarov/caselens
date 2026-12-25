import { expect, type Page } from '@playwright/test';

export type PaneName = 'Case' | 'Record' | 'Activity';

export const panes = (page: Page) => page.getByTestId('workspace-panes');

/** Opens a pane of the case workspace (M12a) where it is behind a tab; elsewhere it is in view. */
export async function showPane(page: Page, pane: PaneName): Promise<void> {
  await expect(page.getByTestId('investigation')).toBeVisible();
  await expect(panes(page)).toHaveAttribute('data-layout', /^(one|two|three)$/);
  const tab = page.getByRole('tab', { name: pane });
  if ((await tab.count()) > 0) await tab.click();
}
