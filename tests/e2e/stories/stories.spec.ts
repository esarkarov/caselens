import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { fontFaults } from '../src/font-faults';

interface Story {
  readonly id: string;
  readonly type: string;
  readonly tags: readonly string[];
}

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

/** The stories are only known once the server runs, so each test takes its share of them. */
const SHARES = 4;

const SHEET: Readonly<Record<Theme, string>> = {
  light: 'rgb(255, 255, 255)',
  dark: 'rgb(19, 32, 30)',
};

/** A story is a part of a page, so these rules for a whole page say nothing about it. */
const PAGE_RULES = ['landmark-one-main', 'page-has-heading-one', 'region'];

const WIDE = { width: 1280, height: 900 };
const NARROW = { width: 320, height: 800 };

async function storiesOf(page: Page): Promise<Story[]> {
  const answer = await page.request.get('/index.json');
  const { entries } = (await answer.json()) as { entries: Record<string, Story> };
  return Object.values(entries).filter(({ type }) => type === 'story');
}

/** Opens a story and waits for its last step. Returns that step: `finished`, or what went wrong. */
async function open(page: Page, id: string, theme: Theme): Promise<string> {
  // The add-on's own check would run axe a second time.
  await page.goto(`/iframe.html?id=${id}&viewMode=story&globals=theme:${theme};a11y.manual:!true`);
  const phase = await page.waitForFunction(() => {
    const { __STORYBOOK_PREVIEW__: preview } = globalThis as typeof globalThis & {
      __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } };
    };
    const now = preview?.currentRender?.phase;
    return now === 'finished' || now === 'errored' || now === 'aborted' ? now : null;
  });
  await page.evaluate(() => document.fonts.ready);
  return String(await phase.jsonValue());
}

const accessibilityFindings = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).disableRules(PAGE_RULES).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`,
  );
};

/** Tabular figures widen the commas and full stops of the font, so no text asks for them. */
const specialFigures = (page: Page) =>
  page
    .locator('body *')
    .evaluateAll((elements) =>
      elements
        .filter((element) => getComputedStyle(element).fontVariantNumeric !== 'normal')
        .map((element) => element.outerHTML.slice(0, 80)),
    );

for (const theme of THEMES) {
  for (let share = 0; share < SHARES; share += 1) {
    test(`stories in the ${theme} theme, part ${String(share + 1)} of ${String(SHARES)}`, async ({
      page,
      baseURL,
    }) => {
      const errors: string[] = [];
      const requests: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        const url = new URL(request.url());
        const local = url.origin === baseURL && !url.pathname.startsWith('/api');
        if (!local && !['data:', 'blob:'].includes(url.protocol)) requests.push(request.url());
      });
      await page.emulateMedia({ reducedMotion: 'reduce' });

      const stories = await storiesOf(page);
      expect(stories.length).toBeGreaterThan(SHARES);
      for (const { id, tags } of stories.filter((_story, at) => at % SHARES === share)) {
        errors.length = 0;
        requests.length = 0;
        await page.setViewportSize(WIDE);
        expect.soft(await open(page, id, theme), `${id}: last step`).toBe('finished');
        const sheet = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect.soft(sheet, `${id}: theme`).toBe(SHEET[theme]);
        expect.soft(await accessibilityFindings(page), `${id}: accessibility`).toEqual([]);
        expect.soft(await fontFaults(page), `${id}: fonts`).toEqual([]);
        expect.soft(await specialFigures(page), `${id}: figures`).toEqual([]);
        expect
          .soft((await page.locator('[data-fallback]').count()) > 0, `${id}: has a fallback`)
          .toBe(tags.includes('fallback'));

        await page.setViewportSize(NARROW);
        const wider = await page.evaluate(() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          return scrollWidth - clientWidth;
        });
        expect.soft(wider, `${id}: wider than 320 px`).toBeLessThanOrEqual(0);

        const reported = tags.includes('reported-error');
        expect.soft(errors.length > 0, `${id}: ${errors.join('\n')}`).toBe(reported);
        expect.soft(requests, `${id}: requests to another address`).toEqual([]);
      }
    });
  }
}

test('a key-value list puts every kind of value on the baseline of its label', async ({ page }) => {
  await page.setViewportSize(WIDE);
  await open(page, 'catalog-key-value-list--every-kind-of-value', 'light');
  const distances = await page.locator('dt').evaluateAll((terms) => {
    const baselineOf = (element: Element) => {
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:0';
      element.prepend(probe);
      const { bottom } = probe.getBoundingClientRect();
      probe.remove();
      return bottom;
    };
    return terms.map((term) => {
      const value = term.nextElementSibling;
      if (value === null) throw new Error(`No value after ${term.textContent}`);
      return { label: term.textContent, distance: Math.abs(baselineOf(term) - baselineOf(value)) };
    });
  });
  expect(distances.length).toBeGreaterThanOrEqual(8);
  for (const { label, distance } of distances) expect(distance, label).toBeLessThan(0.5);
});
