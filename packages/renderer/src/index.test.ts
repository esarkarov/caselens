import { PACKAGE_NAME as CATALOG_PACKAGE } from '@caselens/catalog';
import { PACKAGE_NAME as CONTRACTS_PACKAGE } from '@caselens/contracts';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from './index';

function publicExportNames(indexTestFile: string | undefined): string[] {
  if (!indexTestFile) throw new Error('Call publicExportNames from a running test');
  const entry = indexTestFile.replace(/index\.test\.ts$/, 'index.ts');
  const configPath = ts.findConfigFile(entry.replace(/index\.ts$/, ''), (path) =>
    ts.sys.fileExists(path),
  );
  if (!configPath) throw new Error(`No tsconfig.json above ${entry}`);
  const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  const { options } = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    configPath.replace(/tsconfig\.json$/, ''),
  );
  const program = ts.createProgram([entry], { ...options, noEmit: true });
  const source = program.getSourceFile(entry);
  const checker = program.getTypeChecker();
  const module = source && checker.getSymbolAtLocation(source);
  if (!module) throw new Error(`No module found at ${entry}`);
  return checker
    .getExportsOfModule(module)
    .map((symbol) => symbol.name)
    .toSorted();
}

/** Parsing the entry's whole program takes well under a second idle, but past 5 s on a busy machine. */
const TYPESCRIPT_PROGRAM_TIMEOUT_MS = 60_000;

describe('@caselens/renderer public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/renderer');
  });

  it('resolves its workspace dependencies through their public exports', () => {
    expect([CATALOG_PACKAGE, CONTRACTS_PACKAGE]).toEqual([
      '@caselens/catalog',
      '@caselens/contracts',
    ]);
  });

  it(
    'changes its exports only through a Gate A review',
    () => {
      expect(
        publicExportNames(expect.getState().testPath),
        'Every added, removed or renamed export needs the owner-approved Gate A review of ADR 0008; the owner commits the updated snapshot',
      ).toMatchSnapshot();
    },
    TYPESCRIPT_PROGRAM_TIMEOUT_MS,
  );
});
