import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

/**
 * Design system section 1, rule 2: the marker means a person must look. Its colours are used by the
 * renderer's warning tones, the waiting count beside Approvals (M11), the links that lead to a
 * warning or a decision (M12b), a weekday that the agent questions (GA-4), the note that the agent
 * did not read all of the customer's words (M14), the warning about a reply that is older than a
 * decision (M15) and the open decision in the example on the homepage, and by nothing else.
 */
const MAY_USE_MARKER = [
  'apps/web/src/entities/session/components/reply-warning.tsx',
  'apps/web/src/features/home/components/case-excerpt.tsx',
  'apps/web/src/features/navigation/components/count-marker.tsx',
  'apps/web/src/features/workspace/components/passage-link.tsx',
  'apps/web/src/features/workspace/components/record-pane.tsx',
  'packages/renderer/src/components/content.tsx',
  'packages/renderer/src/components/styles.ts',
  'packages/renderer/src/components/weekday-count.tsx',
];

const ROOTS = [
  path.join(REPO_ROOT, 'apps', 'web', 'src'),
  path.join(REPO_ROOT, 'packages', 'renderer', 'src'),
];

const MARKER = /(?<![\w])(?:[\w-]+-|--color-)(?:mark|markink|markline)(?![\w-])/;

const usesMarker = (source: string): boolean => MARKER.test(source);

function sourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(?:ts|tsx|css)$/.test(entry.name))
    .filter((entry) => !/\.test\.tsx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !file.endsWith(path.join('app', 'globals.css')));
}

describe('the marker colours (M11)', () => {
  it('are used only by the files that may use them', () => {
    const files = ROOTS.flatMap(sourceFiles);
    expect(files.length).toBeGreaterThan(50);
    const users = files
      .filter((file) => usesMarker(readFileSync(file, 'utf8')))
      .map((file) => path.relative(REPO_ROOT, file).split(path.sep).join('/'))
      .sort();
    expect(users).toEqual(MAY_USE_MARKER);
  });

  it.each([
    'bg-mark',
    'text-markink',
    'border-markline',
    'border-l-markline',
    'hover:bg-mark',
    'aria-[current=page]:bg-mark/50',
    'var(--color-mark)',
    'outline-markline',
  ])('finds %s', (source) => {
    expect(usesMarker(source)).toBe(true);
  });

  it.each(['marker', 'bookmark', 'markup', 'text-ink', 'Remark', "'mark'", 'markline'])(
    'ignores %s',
    (source) => {
      expect(usesMarker(source)).toBe(false);
    },
  );
});
