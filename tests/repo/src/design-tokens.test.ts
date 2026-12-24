import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

/**
 * UI milestone M10 (R-1): the web app and the renderer style with the design tokens of
 * `apps/web/src/app/globals.css` only. A test, not a lint rule, so the shared ESLint config is
 * unchanged.
 */
const ROOTS = [
  path.join(REPO_ROOT, 'apps', 'web', 'src'),
  path.join(REPO_ROOT, 'packages', 'renderer', 'src'),
];

const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black';
const COLOUR_UTILITY =
  'bg|text|border(?:-[trblxyse])?|outline|ring(?:-offset)?|divide|fill|stroke|from|to|via|decoration|placeholder|accent|caret|shadow';

const RULES: readonly (readonly [string, RegExp])[] = [
  [
    'raw palette colour',
    new RegExp(`(?<![\\w-])(?:${COLOUR_UTILITY})-(?:${PALETTE})(?:-\\d{2,3})?(?:/\\d+)?(?![\\w-])`),
  ],
  ['hex colour', /(?<![\w&])#[0-9a-fA-F]{3,8}(?![\w-])/],
  ['dark: variant', /(?<![\w-])dark:/],
  ['default text size', /(?<![\w-])text-(?:xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/],
  [
    'default radius',
    /(?<![\w-])rounded(?:-[trblse]{1,2})?(?:-(?:xs|sm|md|lg|xl|[234]xl))?(?![\w-])/,
  ],
  ['default shadow', /(?<![\w-])shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|inner))?(?![\w:-])/],
  ['tabular figures', /(?<![\w-])tabular-nums(?![\w-])/],
];

export function styleViolations(source: string): string[] {
  return source.split('\n').flatMap((line, index) =>
    RULES.flatMap(([name, rule]) => {
      const found = rule.exec(line);
      return found ? [`line ${String(index + 1)}: ${name} "${found[0]}"`] : [];
    }),
  );
}

function sourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

describe('design tokens only (M10, R-1)', () => {
  it('the web app and the renderer use no raw palette, hex, dark: variant, default size, radius, shadow or tabular figures', () => {
    const files = ROOTS.flatMap(sourceFiles);
    expect(files.length).toBeGreaterThan(50);
    const violations = files.flatMap((file) =>
      styleViolations(readFileSync(file, 'utf8')).map(
        (problem) => `${path.relative(REPO_ROOT, file).split(path.sep).join('/')} ${problem}`,
      ),
    );
    expect(violations).toEqual([]);
  });

  it.each([
    'className="bg-sky-800 text-white"',
    "'border-l-amber-500'",
    'hover:bg-slate-50',
    'focus-visible:outline-teal-800',
    'aria-pressed:bg-teal-800',
    'bg-slate-900/40',
    'divide-slate-200',
    "color: '#13211f'",
    'dark:bg-sheet',
    'text-sm',
    'md:text-2xl',
    'rounded-md',
    'rounded',
    'rounded-l-lg',
    'shadow-lg',
    'tabular-nums',
  ])('refuses %s', (source) => {
    expect(styleViolations(source)).not.toEqual([]);
  });

  it.each([
    'className="bg-accent text-onacc hover:bg-accenth"',
    'border-l-markline text-markink bg-mark',
    'text-body text-label text-page-title text-side-pane',
    'rounded-control rounded-dialog rounded-none',
    'shadow-dialog',
    'focus-visible:outline-focus',
    'bg-nav/65',
    'href="#content"',
    "'&#8203;'",
    'border-transparent bg-transparent',
  ])('accepts %s', (source) => {
    expect(styleViolations(source)).toEqual([]);
  });
});
