import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cookieValue = vi.hoisted(() => ({ current: undefined as string | undefined }));

vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === 'cl-theme' && cookieValue.current !== undefined
          ? { name, value: cookieValue.current }
          : undefined,
    }),
}));
vi.mock('next/server', () => ({ connection: () => Promise.resolve() }));
vi.mock('./fonts', () => ({
  sans: { variable: 'sans-font-variable' },
  mono: { variable: 'mono-font-variable' },
}));

const { default: RootLayout } = await import('./layout');

async function page(): Promise<string> {
  return renderToStaticMarkup(await RootLayout({ children: <p>Content</p> }));
}

beforeEach(() => {
  cookieValue.current = undefined;
});

describe('the root layout', () => {
  it.each(['light', 'dark'] as const)('sets data-theme="%s" from the cookie', async (theme) => {
    cookieValue.current = theme;

    expect(await page()).toMatch(new RegExp(`^<html lang="en"[^>]* data-theme="${theme}"`));
  });

  it('writes no theme without a cookie, so the page follows the system', async () => {
    expect(await page()).not.toContain('data-theme');
  });

  it.each(['system', 'Dark', '"><script>alert(1)</script>', 'dark; x=1', 'blue'])(
    'never writes the value %s into the page',
    async (value) => {
      cookieValue.current = value;
      const html = await page();

      expect(html).not.toContain('data-theme');
      expect(html).not.toContain(value);
    },
  );

  it('gives the page both self-hosted fonts', async () => {
    expect(await page()).toMatch(/^<html lang="en" class="sans-font-variable mono-font-variable"/);
  });

  it('puts "Skip to content" first in the body, leading to the main element', async () => {
    expect(await page()).toMatch(
      /<body class="antialiased"><a href="#content" class="[^"]*">Skip to content<\/a>/,
    );
  });

  it('titles each page "<page> · CaseLens", and a page without its own title "CaseLens"', async () => {
    const { metadata } = await import('./layout');

    expect(metadata.title).toEqual({ default: 'CaseLens', template: '%s · CaseLens' });
  });

  it('adds no inline script and no style attribute', async () => {
    cookieValue.current = 'dark';
    const html = await page();

    expect(html).not.toMatch(/<script/);
    expect(html).not.toMatch(/\sstyle=/);
  });
});
