import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cookieValue = vi.hoisted(() => ({ current: undefined as string | undefined }));

vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === 'cl-sidebar' && cookieValue.current !== undefined
          ? { name, value: cookieValue.current }
          : undefined,
    }),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/cases' }));
vi.mock('@/features/auth', () => ({
  SessionBoundary: ({ children }: { children: ReactNode }) => children,
  SignOutProvider: ({ children }: { children: ReactNode }) => children,
  AccountMenu: () => null,
}));

const { default: AppLayout } = await import('./layout');

async function page(): Promise<string> {
  const layout = await AppLayout({ children: <main id="content">Content</main> });
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>{layout}</QueryClientProvider>,
  );
}

beforeEach(() => {
  cookieValue.current = undefined;
});

describe('the signed-in layout', () => {
  it.each(['expanded', 'rail'] as const)(
    'writes data-sidebar="%s" from the cookie into the server HTML',
    async (choice) => {
      cookieValue.current = choice;

      expect(await page()).toContain(`<div data-shell="" data-sidebar="${choice}"`);
    },
  );

  it('writes no choice without a cookie, so CSS picks the sidebar by width', async () => {
    expect(await page()).not.toContain('data-sidebar');
  });

  it.each(['drawer', 'Rail', 'collapsed', '"><script>alert(1)</script>', 'rail; x=1', ''])(
    'never writes the value %s into the page',
    async (value) => {
      cookieValue.current = value;
      const html = await page();

      expect(html).not.toContain('data-sidebar');
      if (value !== '') expect(html).not.toContain(value);
    },
  );

  it('adds no inline script and no style attribute', async () => {
    cookieValue.current = 'rail';
    const html = await page();

    expect(html).not.toMatch(/<script/);
    expect(html).not.toMatch(/\sstyle=/);
  });
});
