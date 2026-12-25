import type { Page } from '@playwright/test';

/** The account menu at the foot of the sidebar (M11): theme and sign-out, opened from the role. */
export const accountButton = (page: Page) => page.getByRole('button', { name: /^Account: / });

export async function openAccountMenu(page: Page) {
  await accountButton(page).click();
  return page.getByRole('menu');
}

export async function signOut(page: Page): Promise<void> {
  const menu = await openAccountMenu(page);
  await menu.getByRole('menuitem', { name: 'Sign out' }).click();
}

export async function chooseTheme(page: Page, theme: 'System' | 'Light' | 'Dark'): Promise<void> {
  const menu = await openAccountMenu(page);
  await menu.getByRole('menuitemradio', { name: theme }).click();
}

export async function themeChecked(page: Page, theme: 'System' | 'Light' | 'Dark') {
  const menu = await openAccountMenu(page);
  const checked = await menu
    .getByRole('menuitemradio', { name: theme })
    .getAttribute('aria-checked');
  await page.keyboard.press('Escape');
  return checked === 'true';
}
