import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

const WEB_SRC = path.join(REPO_ROOT, 'apps', 'web', 'src');

const MOCK_CALLS = new Set(['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock']);

/** The path argument of `vi.mock` and its relatives, and of `import()`; null for another call. */
function pathArgument(call: ts.CallExpression): ts.Expression | null {
  const { expression } = call;
  const isMock =
    ts.isPropertyAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    ['vi', 'vitest'].includes(expression.expression.text) &&
    MOCK_CALLS.has(expression.name.text);
  if (!isMock && expression.kind !== ts.SyntaxKind.ImportKeyword) return null;
  return call.arguments[0] ?? null;
}

function pathsIn(file: string, source: string): string[] {
  const paths: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const argument = pathArgument(node);
      if (argument !== null && ts.isStringLiteralLike(argument)) paths.push(argument.text);
      // `vi.mock(import('./x'))` is found at its import().
      else if (
        argument !== null &&
        !(ts.isCallExpression(argument) && argument.expression.kind === ts.SyntaxKind.ImportKeyword)
      ) {
        throw new Error(`${file}: the path in ${node.getText()} is not a fixed text`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(
    ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    ),
  );
  return paths;
}

const isLocal = (target: string) => target.startsWith('.') || target.startsWith('@/');

/**
 * Vitest does not report a mock whose path leads nowhere: the real module runs.
 * @param file POSIX path under src/
 * @param files all files under src/, so a wrong case fails on Windows too
 */
function stalePaths(file: string, source: string, files: ReadonlySet<string>): string[] {
  return pathsIn(file, source)
    .filter(isLocal)
    .filter((target) => {
      const resolved = target.startsWith('@/')
        ? path.posix.normalize(target.slice(2))
        : path.posix.join(path.posix.dirname(file), target);
      return !['', '.ts', '.tsx', '/index.ts', '/index.tsx'].some((end) =>
        files.has(`${resolved}${end}`),
      );
    });
}

const webFiles = readdirSync(WEB_SRC, { withFileTypes: true, recursive: true })
  .filter((entry) => entry.isFile())
  .map((entry) =>
    path.relative(WEB_SRC, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
  );

describe('paths in mocks and dynamic imports of apps/web/src', () => {
  const sources = webFiles
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => ({ file, source: readFileSync(path.join(WEB_SRC, file), 'utf8') }));

  it('lead to a file', () => {
    const files = new Set(webFiles);
    const stale = sources.flatMap(({ file, source }) =>
      stalePaths(file, source, files).map((target) => `${file}: ${target}`),
    );
    expect(stale).toEqual([]);
  });

  it('are found at all', () => {
    const found = sources.flatMap(({ file, source }) => pathsIn(file, source).filter(isLocal));
    expect(found.some((target) => target.startsWith('@/'))).toBe(true);
    expect(found.some((target) => target.startsWith('.'))).toBe(true);
  });

  const TEST_FILE = 'features/auth/components/menu.test.tsx';
  const FILES = new Set([
    TEST_FILE,
    'features/auth/index.ts',
    'features/auth/utils/leave-page.ts',
    'features/auth/components/menu.tsx',
  ]);
  const CALLS = [
    (target: string) => `vi.mock('${target}', () => ({ leavePage: vi.fn() }));`,
    (target: string) => `vi.mock('${target}');`,
    (target: string) => `vi.mock(import('${target}'));`,
    (target: string) => `it('x', () => { vi.doMock('${target}', () => ({})); });`,
    (target: string) =>
      `vi.mock('next/navigation', async () => ({ ...(await vi.importActual('${target}')) }));`,
    (target: string) =>
      `vi.mock('next/navigation', async () => (await import('${target}')).fake());`,
    (target: string) => `const { Menu } = await import('${target}');`,
  ].map((call) => [call('…'), call] as const);

  it.each(CALLS)('are checked in %s', (_, call) => {
    for (const stale of [
      '../leave-page',
      '@/features/auth/leave-page',
      '../utils/Leave-page',
      '@/features/sign-in',
    ]) {
      expect(stalePaths(TEST_FILE, call(stale), FILES)).toEqual([stale]);
    }
    for (const right of [
      '../utils/leave-page',
      '@/features/auth/utils/leave-page',
      '@/features/auth',
      './menu',
      'next/navigation',
    ]) {
      expect(stalePaths(TEST_FILE, call(right), FILES)).toEqual([]);
    }
  });

  it('must be a fixed text, so that no path escapes the check', () => {
    expect(() => pathsIn(TEST_FILE, 'vi.mock(target);')).toThrow('is not a fixed text');
  });
});
