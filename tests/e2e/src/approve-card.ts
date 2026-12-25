import { expect, type Locator, type Page } from '@playwright/test';

/** The confirmation that Approve in a card opens (M12b); its title is the server's text. */
export const confirmation = (page: Page, effect: string): Locator =>
  page.getByRole('dialog', { name: `${effect}?` });

/** Approves the action of a card and confirms it. `effect` is what the card says it would do. */
export async function approveCard(page: Page, title: string): Promise<void> {
  const card = page.getByRole('region', { name: title });
  await card.getByRole('button', { name: /^Approve/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Approve' }).click();
  await expect(dialog).toHaveCount(0);
}
