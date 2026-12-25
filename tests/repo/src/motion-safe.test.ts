import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

/**
 * Every class that starts or times motion carries `motion-safe:`, so a person who asked for less
 * motion gets none. `duration-*` counts: CSS transitions every property by default, so a duration
 * alone already animates.
 */
const ROOTS = [
  path.join(REPO_ROOT, 'apps', 'web', 'src'),
  path.join(REPO_ROOT, 'packages', 'renderer', 'src'),
];

const MOTION = /(?:^|:)!?(?:(?:animate|transition|duration)(?:-|!?$)|\[(?:animation|transition))/;
const GUARDED = /(?:^|:)motion-safe:/;

/** Reads string and template literals only, so comments and visible text may use the words. */
export function motionViolations(source: string): string[] {
  const file = ts.createSourceFile(
    'source.tsx',
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TSX,
  );
  const problems: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    ) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      for (const name of node.text.split(/\s+/)) {
        if (MOTION.test(name) && !GUARDED.test(name)) {
          problems.push(`line ${String(line)}: "${name}" lacks motion-safe:`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return problems;
}

function sourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .filter((entry) => !/\.test\.tsx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

describe('motion only for people who accept it', () => {
  it.each(ROOTS.map((root) => [path.relative(REPO_ROOT, root).split(path.sep).join('/'), root]))(
    '%s has no animation or transition class without motion-safe:',
    (_label, root) => {
      const files = sourceFiles(root);
      expect(files.length).toBeGreaterThan(10);
      const violations = files.flatMap((file) =>
        motionViolations(readFileSync(file, 'utf8')).map(
          (problem) => `${path.relative(REPO_ROOT, file).split(path.sep).join('/')} ${problem}`,
        ),
      );
      expect(violations).toEqual([]);
    },
  );

  it.each([
    '<div className="h-4 animate-pulse" />',
    '<div className="transition" />',
    "cx('hover:transition-colors')",
    "cx('duration-120')",
    "cx('motion-reduce:transition-colors')",
    "cx('not-motion-safe:animate-pulse')",
    "cx('data-[state=open]:animate-drawer-in')",
    "cx('!animate-pulse')",
    "cx('[animation:spin_1s]')",
    'cx(`p-2 animate-${name}`)',
    'cx(`${base} transition-colors`)',
    "cx({ 'animate-pulse': busy })",
  ])('refuses %s', (source) => {
    expect(motionViolations(source)).toHaveLength(1);
  });

  it.each([
    '<div className="motion-safe:animate-pulse" />',
    "cx('motion-safe:transition-colors motion-safe:duration-120')",
    "cx('motion-safe:data-[state=open]:animate-drawer-in')",
    "cx('hover:motion-safe:transition-colors')",
    '<p>The transition is over</p>',
    '// a transition takes effect at once',
    "import { x } from './transition-rules'",
  ])('accepts %s', (source) => {
    expect(motionViolations(source)).toEqual([]);
  });
});
