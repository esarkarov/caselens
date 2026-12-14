import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

import { E2E_DATABASE, PORTS, SCENARIOS } from './runs-setup';

const HARNESS = fileURLToPath(new URL('./harness/server.ts', import.meta.url));
const LOOPBACK = '127.0.0.1';

/**
 * Starts the harness with a described target. Its first step is the reset, so a refusal ends the
 * process. The URLs point at a closed port: if the check were gone, a reset could reach nothing.
 */
function startAgainst(hosts: readonly string[], names: readonly string[]) {
  const settings = {
    proxyPort: PORTS.proxy,
    apiPort: PORTS.api,
    scenarios: SCENARIOS,
    target: { hosts, names },
  };
  const unreachable = `postgres://nobody@${LOOPBACK}:1/${names[0] ?? 'absent'}`;
  const result = spawnSync(
    process.execPath,
    [HARNESS, Buffer.from(JSON.stringify(settings)).toString('base64url')],
    {
      encoding: 'utf8',
      timeout: 30_000,
      env: { DATABASE_URL: unreachable, DATABASE_ADMIN_URL: unreachable, NODE_ENV: 'test' },
    },
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const absent = `absent_${randomUUID().replaceAll('-', '')}`;

for (const [title, hosts, names, reason] of [
  ['another database', [LOOPBACK], [absent], `the database ${absent} is not an e2e database`],
  [
    'another database behind only one of the two URLs',
    [LOOPBACK, LOOPBACK],
    [E2E_DATABASE, absent],
    `the database ${absent} is not an e2e database`,
  ],
  [
    'a name that only contains the e2e suffix',
    [LOOPBACK],
    [`${E2E_DATABASE}_${absent}`],
    'is not an e2e database',
  ],
  [
    'the e2e name on another machine',
    [LOOPBACK, 'db.example.test'],
    [E2E_DATABASE],
    'the database host db.example.test is not this machine',
  ],
  ['no target at all', [], [], 'no database target was given'],
] as const) {
  test(`the harness refuses to reset ${title}, before any reset step runs`, () => {
    const { status, output } = startAgainst(hosts, names);

    expect(status).not.toBe(0);
    expect(output).toContain('harness: database reset refused');
    expect(output).toContain(reason);
    expect(output).not.toContain('db:reset');
    expect(output).not.toContain('e2e:reset');
    expect(output).not.toContain('harness step failed');
  });
}
