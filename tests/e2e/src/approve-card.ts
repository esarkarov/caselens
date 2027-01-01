import { expect, type Locator, type Page } from '@playwright/test';

/** The confirmation that Approve in a card opens (M12b); its title is the server's text. */
export const confirmation = (page: Page, effect: string): Locator =>
  page.getByRole('dialog', { name: `${effect}?` });

/** Confirms the reply that "Send reply…" in a card asks about; its text is shown there. */
export async function confirmReply(page: Page, text: string | RegExp): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Send this reply to the customer?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog.getByRole('region', { name: 'Text of the reply' })).toContainText(text);
  await dialog.getByRole('button', { name: 'Send reply' }).click();
  await expect(dialog).toHaveCount(0);
}

/** Approves the action of a card and confirms it. `effect` is what the card says it would do. */
export async function approveCard(page: Page, title: string): Promise<void> {
  const card = page.getByRole('region', { name: title });
  await card.getByRole('button', { name: /^Approve/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Approve' }).click();
  await expect(dialog).toHaveCount(0);
}
