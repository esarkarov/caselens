import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(path.join(import.meta.dirname, 'globals.css'), 'utf8');

/** The design system's colour tokens, section 2. */
const TOKENS = [
  'ground',
  'sheet',
  'pane',
  'raise',
  'ink',
  'ink2',
  'muted',
  'line',
  'field',
  'nav',
  'nav2',
  'navink',
  'navmut',
  'accent',
  'accenth',
  'onacc',
  'focus',
  'mark',
  'markink',
  'markline',
  'bad',
  'ok',
] as const;
type Token = (typeof TOKENS)[number];

function block(pattern: RegExp): string {
  const start = pattern.exec(css);
  if (!start) throw new Error(`No block matches ${String(pattern)}`);
  let depth = 0;
  for (let index = css.indexOf('{', start.index); index < css.length; index++) {
    if (css[index] === '{') depth++;
    if (css[index] === '}' && --depth === 0) return css.slice(start.index, index + 1);
  }
  throw new Error(`Unclosed block ${String(pattern)}`);
}

function colours(source: string): Record<string, string> {
  return Object.fromEntries(
    [...source.matchAll(/--color-([a-z0-9]+):\s*(#[0-9a-f]{6});/g)].map((m): [string, string] => [
      m[1] ?? '',
      m[2] ?? '',
    ]),
  );
}

const light = colours(block(/@theme\s*\{/));
const darkChosen = colours(block(/:root\[data-theme='dark'\]\s*\{/));
const darkSystem = colours(
  block(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme='light'\]\)/),
);

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [high, low] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

/** Section 2, "Measured contrast": the pair, its measured values and what it needs. */
const PAIRS: readonly (readonly [Token, Token, number, number, number])[] = [
  ['ink', 'sheet', 16.6, 14.5, 4.5],
  ['muted', 'sheet', 6.0, 6.7, 4.5],
  ['muted', 'pane', 5.5, 7.2, 4.5],
  ['muted', 'ground', 5.0, 7.6, 0],
  ['markink', 'mark', 10.8, 8.2, 4.5],
  ['onacc', 'accent', 7.5, 8.7, 4.5],
  ['navmut', 'nav', 7.5, 7.9, 4.5],
  ['bad', 'sheet', 7.2, 8.2, 4.5],
  ['ok', 'pane', 6.1, 9.8, 4.5],
  ['field', 'sheet', 3.8, 4.2, 3],
  ['focus', 'sheet', 7.5, 10.5, 3],
];

/** Pairs the product and the renderer use beyond the table, each with what it needs. */
const USED: readonly (readonly [Token, Token, number])[] = [
  ['ink', 'pane', 4.5],
  ['ink', 'ground', 4.5],
  ['ink', 'raise', 4.5],
  ['ink2', 'sheet', 4.5],
  ['ink2', 'pane', 4.5],
  ['muted', 'raise', 4.5],
  ['ok', 'sheet', 4.5],
  ['bad', 'pane', 4.5],
  ['accent', 'sheet', 4.5],
  ['accent', 'pane', 4.5],
  ['onacc', 'accenth', 4.5],
  ['field', 'pane', 3],
  ['field', 'raise', 3],
  ['markline', 'sheet', 3],
  ['bad', 'raise', 3],
  ['focus', 'pane', 3],
  ['focus', 'ground', 3],
];

describe('colour tokens in globals.css', () => {
  it('defines every token of the design system in @theme and in both dark copies', () => {
    for (const set of [light, darkChosen, darkSystem]) {
      expect(Object.keys(set).sort()).toEqual([...TOKENS].sort());
    }
  });

  it('gives no text size the name of a colour, so text-<name> has one meaning', () => {
    const sizes = [...block(/@theme\s*\{/).matchAll(/--text-([a-z0-9-]+):/g)].map((m) => m[1]);
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((size) => (TOKENS as readonly string[]).includes(size ?? ''))).toEqual([]);
  });

  it('writes the dark values twice, the same in both copies', () => {
    expect(darkSystem).toEqual(darkChosen);
  });

  it('defines no raw palette colour and no other colour namespace', () => {
    expect(block(/@theme\s*\{/)).toContain('--color-*: initial;');
  });

  it.each([
    ['light', light, 2],
    ['dark', darkChosen, 3],
  ] as const)('meets every measured contrast of section 2 in the %s theme', (_, set, column) => {
    for (const pair of PAIRS) {
      const [foreground, background, , , needs] = pair;
      const measured = contrast(set[foreground] ?? '', set[background] ?? '');
      expect.soft(measured, `${foreground} on ${background}`).toBeGreaterThanOrEqual(needs);
      expect
        .soft(Math.round(measured * 10) / 10, `${foreground} on ${background}, as recorded`)
        .toBe(pair[column]);
    }
  });

  it.each([
    ['light', light],
    ['dark', darkChosen],
  ] as const)('meets the needed contrast of every other pair in use in the %s theme', (_, set) => {
    for (const [foreground, background, needs] of USED) {
      expect
        .soft(
          contrast(set[foreground] ?? '', set[background] ?? ''),
          `${foreground} on ${background}`,
        )
        .toBeGreaterThanOrEqual(needs);
    }
  });

  it('never lets the browser fake a weight or a slant the font files do not hold', () => {
    expect(block(/@layer base\s*\{/)).toMatch(/html\s*\{[^}]*font-synthesis:\s*none;/);
  });

  it('lets native controls and scrollbars follow the theme', () => {
    expect(block(/:root\s*\{/)).toMatch(/color-scheme:\s*light;/);
    expect(block(/:root\[data-theme='dark'\]\s*\{/)).toMatch(/color-scheme:\s*dark;/);
    expect(
      block(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme='light'\]\)/),
    ).toMatch(/color-scheme:\s*dark;/);
  });
});
