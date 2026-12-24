import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { ThemeProvider } from '@/shared/lib/theme-provider';

import { ThemeChoice } from './theme-choice';

const clearCookie = () => {
  document.cookie = 'cl-theme=; Path=/; Max-Age=0';
};

afterEach(() => {
  delete document.documentElement.dataset.theme;
  clearCookie();
});

describe('ThemeChoice', () => {
  it('offers System, Light and Dark under a visible label, with the current choice checked', () => {
    render(
      <ThemeProvider initial="dark">
        <ThemeChoice />
      </ThemeProvider>,
    );

    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    expect(group).toBeVisible();
    expect(screen.getByRole('radio', { name: 'System' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Light' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  });

  it('checks System when the server found no choice', () => {
    render(
      <ThemeProvider initial={null}>
        <ThemeChoice />
      </ThemeProvider>,
    );

    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
  });

  it('changes the page at once and keeps the choice in the cookie', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initial={null}>
        <ThemeChoice />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('radio', { name: 'Dark' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.cookie).toBe('cl-theme=dark');
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Light' }));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.cookie).toBe('cl-theme=light');
  });

  it('follows the system again and deletes the cookie when System is chosen', async () => {
    const user = userEvent.setup();
    document.documentElement.dataset.theme = 'light';
    document.cookie = 'cl-theme=light; Path=/';
    render(
      <ThemeProvider initial="light">
        <ThemeChoice />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('radio', { name: 'System' }));

    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.documentElement).not.toHaveAttribute('data-theme');
    expect(document.cookie).toBe('');
  });

  it('is operable with the arrow keys', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initial={null}>
        <ThemeChoice />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('radio', { name: 'System' }));
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
