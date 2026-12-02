import { readFileSync } from 'node:fs';

import { RELEASE_AGE, REPO_ROOT, readPayload } from './hook-io.mjs';

process.exitCode = 2;
try {
  const { tool_input: input } = await readPayload();
  const { command } = input;
  if (typeof command !== 'string') throw new Error('the command is missing');
  const ranPnpm = /\b(corepack|pnpm)\b/i.test(command);
  const settings = ranPnpm ? readFileSync(`${REPO_ROOT}/pnpm-workspace.yaml`, 'utf8') : '';
  if (settings.split('\n').some((line) => RELEASE_AGE.test(line.replace(/#.*$/, '')))) {
    process.stderr.write(
      'check-workspace: pnpm-workspace.yaml now holds a release-age setting, which pnpm can write by itself (ADR 0009). Stop, remove it, install by package name or choose an older release, and tell the owner.\n',
    );
  } else {
    process.exitCode = 0;
  }
} catch (error) {
  const reason = error instanceof Error ? error.message : 'unknown error';
  process.stderr.write(`check-workspace could not verify pnpm-workspace.yaml: ${reason}\n`);
}
