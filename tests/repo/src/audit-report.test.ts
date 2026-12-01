import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

/** U+202E, the right-to-left override. */
const RLO = String.fromCodePoint(0x202e);
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'audit-report.mjs');

/** Prints the Nth entry of a JSON sequence, one entry per invocation (state kept in a file). */
const RUNNER = `
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const [stateFile, sequenceFile] = process.argv.slice(2);
const sequence = JSON.parse(readFileSync(sequenceFile, 'utf8'));
const calls = existsSync(stateFile) ? Number(readFileSync(stateFile, 'utf8')) : 0;
writeFileSync(stateFile, String(calls + 1));
const entry = sequence[Math.min(calls, sequence.length - 1)];
process.stdout.write(entry.stdout);
process.exitCode = entry.exit ?? 0;
`;

interface Run {
  code: number;
  stdout: string;
  stderr: string;
  summary: string;
  calls: number;
}

let workDir = '';
let counter = 0;

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), 'audit-report-'));
  writeFileSync(path.join(workDir, 'runner.mjs'), RUNNER);
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

interface Options {
  level?: string;
  event?: string;
  attempts?: number;
  /** Replaces the audit command (default: the sequence runner). */
  command?: string[];
}

/** Runs the script with `outputs` as the successive stdout of the audit command. */
function run(
  outputs: readonly (string | { stdout: string; exit?: number })[],
  options: Options = {},
) {
  counter += 1;
  const id = String(counter);
  const sequenceFile = path.join(workDir, `sequence-${id}.json`);
  const stateFile = path.join(workDir, `state-${id}`);
  const summaryFile = path.join(workDir, `summary-${id}.md`);
  writeFileSync(
    sequenceFile,
    JSON.stringify(outputs.map((entry) => (typeof entry === 'string' ? { stdout: entry } : entry))),
  );
  const args = [
    SCRIPT,
    '--retry-base-ms',
    '1',
    '--attempts',
    String(options.attempts ?? 3),
    '--event',
    options.event ?? 'schedule',
    '--summary-file',
    summaryFile,
    ...(options.level === undefined ? [] : ['--level', options.level]),
    '--',
    ...(options.command ?? [
      process.execPath,
      path.join(workDir, 'runner.mjs'),
      stateFile,
      sequenceFile,
    ]),
  ];
  return new Promise<Run>((resolve) => {
    execFile(process.execPath, args, { cwd: workDir }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
      resolve({
        code,
        stdout,
        stderr,
        summary: existsSync(summaryFile) ? readFileSync(summaryFile, 'utf8') : '',
        calls: existsSync(stateFile) ? Number(readFileSync(stateFile, 'utf8')) : 0,
      });
    });
  });
}

function advisory(overrides: Record<string, unknown> = {}) {
  return {
    findings: [{ version: '1.0.0', paths: ['.>pkg'] }],
    id: 1,
    title: 'Example advisory',
    module_name: 'example-pkg',
    vulnerable_versions: '<1.2.3',
    patched_versions: '>=1.2.3',
    severity: 'moderate',
    cwe: 'CWE-1',
    github_advisory_id: 'GHSA-cccc-ffff-gggg',
    url: 'https://github.com/advisories/GHSA-cccc-ffff-gggg',
    ...overrides,
  };
}

function report(advisories: Record<string, unknown>[], counts: Record<string, number> = {}) {
  return JSON.stringify({
    advisories: Object.fromEntries(advisories.map((entry, index) => [String(index + 1), entry])),
    metadata: {
      vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, ...counts },
      totalDependencies: 42,
    },
  });
}

const CLEAN = report([]);
const MODERATE = report([advisory()], { moderate: 1 });
const HIGH = report([advisory({ severity: 'high', github_advisory_id: 'GHSA-hhhh-jjjj-mmmm' })], {
  high: 1,
});
const CRITICAL = report(
  [
    advisory({ severity: 'critical', github_advisory_id: 'GHSA-ghv9-86vm-4v8m' }),
    advisory({ severity: 'low', github_advisory_id: 'GHSA-pppp-qqqq-rrrr' }),
  ],
  { critical: 1, low: 1 },
);
const REGISTRY_ERROR = JSON.stringify({
  error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE', message: 'responded with 500: boom' },
});

describe('audit-report: outcomes', () => {
  it('passes a clean report and says so', async () => {
    const result = await run([CLEAN]);
    expect(result.code).toBe(0);
    expect(result.summary).toContain('**Result: pass.** No known advisories');
    expect(result.summary).not.toContain('UNAVAILABLE');
    expect(result.calls).toBe(1);
  });

  it('passes findings below the level, lists them and does not retry', async () => {
    const result = await run([MODERATE]);
    expect(result.code).toBe(0);
    expect(result.summary).toContain('1 advisory below `high`, listed but not failing');
    expect(result.summary).toContain(
      '[GHSA-cccc-ffff-gggg](https://github.com/advisories/GHSA-cccc-ffff-gggg)',
    );
    expect(result.stdout).toMatch(
      /^::warning title=Dependency audit::1 advisory below high: GHSA-cccc-ffff-gggg\./m,
    );
    expect(result.stdout).not.toContain('::error');
    expect(result.calls).toBe(1);
  });

  it('fails on a high advisory with a count and the id', async () => {
    const result = await run([{ stdout: HIGH, exit: 1 }]);
    expect(result.code).toBe(1);
    expect(result.summary).toContain('**Result: FAIL.** 1 advisory at or above `high`');
    expect(result.stdout).toContain(
      '::error title=Dependency audit::1 advisory at or above high: GHSA-hhhh-jjjj-mmmm.',
    );
    expect(result.calls).toBe(1);
  });

  it('fails on a critical advisory and still lists the low one below the level', async () => {
    const result = await run([{ stdout: CRITICAL, exit: 1 }]);
    expect(result.code).toBe(1);
    expect(result.summary).toContain('At or above `high` (fail the job):');
    expect(result.summary).toContain('Below `high` (do not fail the job):');
  });

  it('honours --level: moderate fails on a moderate advisory, critical passes a high one', async () => {
    expect((await run([MODERATE], { level: 'moderate' })).code).toBe(1);
    expect((await run([HIGH], { level: 'critical' })).code).toBe(0);
  });

  it('fails closed on an unknown severity', async () => {
    const odd = report([advisory({ severity: 'catastrophic' })]);
    const result = await run([odd]);
    expect(result.code).toBe(1);
    expect(result.summary).toContain('**unknown**');
  });
});

describe('audit-report: the audit is unavailable', () => {
  const unavailable: Record<string, string> = {
    'empty output': '',
    'whitespace only': '  \n',
    'malformed JSON': '{"advisories": {',
    'a registry error': REGISTRY_ERROR,
    'an array': '[]',
    'a missing advisories key': '{"metadata":{}}',
    'advisories that are not objects': '{"advisories":{"1":"x"}}',
    'counts that contradict an empty list': report([], { critical: 2 }),
  };

  it.each(Object.entries(unavailable))(
    'fails scheduled and manual runs with a distinct message: %s',
    async (_name, output) => {
      for (const event of ['schedule', 'workflow_dispatch', 'push']) {
        const result = await run([output], { event });
        expect(result.code).toBe(2);
        expect(result.summary).toContain('AUDIT UNAVAILABLE. This is not a clean result.');
        expect(result.summary).toContain('This job fails');
        expect(result.summary).not.toContain('No known advisories');
        expect(result.summary).not.toContain('Result: pass');
        expect(result.stdout).toContain('::error title=Dependency audit unavailable::');
      }
    },
  );

  it.each(Object.entries(unavailable))(
    'does not block pull-request runs but warns and says so: %s',
    async (_name, output) => {
      const result = await run([output], { event: 'pull_request' });
      expect(result.code).toBe(0);
      expect(result.summary).toContain('AUDIT UNAVAILABLE. This is not a clean result.');
      expect(result.summary).toContain('Pull-request runs do not block');
      expect(result.summary).not.toContain('No known advisories');
      expect(result.stdout).toContain('::warning title=Dependency audit unavailable::');
      expect(result.stdout).not.toContain('::error');
    },
  );

  it('retries with backoff and then reports unavailable after every attempt', async () => {
    const result = await run([REGISTRY_ERROR], { attempts: 3 });
    expect(result.calls).toBe(3);
    expect(result.code).toBe(2);
    expect(result.summary).toContain('after 3 attempts');
    expect(result.summary).toContain('`ERR_PNPM_AUDIT_BAD_RESPONSE`');
  });

  it('recovers when a retry returns a valid report', async () => {
    const result = await run([REGISTRY_ERROR, '', CLEAN]);
    expect(result.calls).toBe(3);
    expect(result.code).toBe(0);
    expect(result.summary).toContain('No known advisories');
  });

  it('still fails on findings found by a retry', async () => {
    const result = await run([REGISTRY_ERROR, { stdout: HIGH, exit: 1 }]);
    expect(result.calls).toBe(2);
    expect(result.code).toBe(1);
  });

  it('treats a command that cannot start as unavailable', async () => {
    const result = await run([CLEAN], {
      command: ['definitely-not-a-real-command-audit'],
      attempts: 2,
    });
    expect(result.code).toBe(2);
    expect(result.summary).toContain('`could-not-run`');
  });
});

describe('audit-report: arguments', () => {
  it.each([
    ['an unknown level', ['--level', 'none']],
    ['a non-numeric attempts value', ['--attempts', 'many']],
    ['too many attempts', ['--attempts', '99']],
    ['an unknown flag', ['--bogus']],
  ])('rejects %s with exit code 3 before running anything', async (_name, flags) => {
    const result = await new Promise<{ code: number; stderr: string }>((resolve) => {
      execFile(
        process.execPath,
        [SCRIPT, ...flags, '--', process.execPath, '-e', ''],
        (error, _out, stderr) => {
          resolve({ code: typeof error?.code === 'number' ? error.code : 0, stderr });
        },
      );
    });
    expect(result.code).toBe(3);
    expect(result.stderr).toContain('invalid arguments');
  });
});

describe('audit-report: hostile advisory data stays inert', () => {
  const HOSTILE_TITLE =
    '::error::pwned%0A::warning::injected\n::set-output name=x::y `$(touch PWNED_TITLE)` ' +
    '<script>alert(1)</script> [click](https://evil.example/x) ![i](https://evil.example/i.png) ' +
    '@everyone #123 </pre><img src=x onerror=alert(1)> | table | break ' +
    RLO;
  const hostile = report(
    [
      advisory({
        severity: 'high',
        title: HOSTILE_TITLE,
        module_name: '::error::name`$(touch PWNED_NAME)`',
        vulnerable_versions: '<1.0.0\n::error::range',
        patched_versions: '`$(touch PWNED_PATCHED)`',
        github_advisory_id: 'GHSA-cccc-ffff-gggg',
        url: 'https://evil.example/advisory?x=%0A::error::url',
        findings: [{ version: '1', paths: ['.>a\n::error::path>`$(touch PWNED_PATH)`'] }],
      }),
      advisory({
        severity: 'high',
        title: 'x'.repeat(100_000),
        module_name: 'ok-name',
        github_advisory_id: 'GHSA-cccc-ffff-gggg"><script>alert(2)</script>',
        findings: [{ version: '1', paths: ['p'.repeat(100_000)] }],
      }),
      advisory({ severity: 'high\n::error::sev', title: '%0A::error::%25', module_name: 'b' }),
    ],
    { high: 3 },
  );

  it('emits only fixed annotations, no injected workflow commands and no code execution', async () => {
    const result = await run([{ stdout: hostile, exit: 1 }]);
    expect(result.code).toBe(1);

    const commandLines = result.stdout
      .split('\n')
      .filter((line) => line.trimStart().startsWith('::'));
    expect(commandLines).toHaveLength(1);
    expect(commandLines[0]).toMatch(
      /^::error title=Dependency audit::3 advisories at or above high: GHSA-cccc-ffff-gggg, GHSA-cccc-ffff-gggg, unrecognised-id\. See the job summary\.$/,
    );
    expect(result.stdout).not.toContain('pwned');
    expect(result.stdout).not.toContain('evil');
    expect(result.stdout).not.toContain('injected');

    for (const marker of ['PWNED_TITLE', 'PWNED_NAME', 'PWNED_PATCHED', 'PWNED_PATH']) {
      expect(existsSync(path.join(workDir, marker))).toBe(false);
    }
  });

  it('renders the summary inert: code spans, validated ids, one allowed link, bounded size', async () => {
    const result = await run([{ stdout: hostile, exit: 1 }]);
    const { summary } = result;

    expect(summary.length).toBeLessThan(4000);
    for (const line of summary.split('\n')) {
      expect(line).toMatch(/^(### |\*\*|- \*\*|At or above|Below|Fail level|$)/);
    }

    // The only link is to the validated advisory id.
    const links = summary.replace(/`[^`\n]*`/g, '``').match(/\]\([^)]*\)/g) ?? [];
    // Two of the three hostile advisories have a valid id; the third is shown without a link.
    expect(links).toEqual(Array(2).fill('](https://github.com/advisories/GHSA-cccc-ffff-gggg)'));

    // Outside inline code spans nothing but our own fixed text and the validated link remains.
    const outsideCode = summary
      .split('\n')
      .map((line) => line.replace(/`[^`\n]*`/g, '``').replace(/\[GHSA-[^\]]*\]\([^)]*\)/g, ''))
      .join('\n');
    for (const fragment of [
      '<',
      '>',
      '$(',
      '::',
      '%0A',
      'evil',
      '@everyone',
      'onerror',
      RLO,
      '|',
    ]) {
      expect(outsideCode).not.toContain(fragment);
    }
    // Every line has balanced backticks: untrusted text cannot close a code span early.
    for (const line of summary.split('\n')) {
      expect((line.match(/`/g) ?? []).length % 2).toBe(0);
    }
    expect(summary).not.toContain('\n::');
    expect(summary).not.toContain(RLO);
  });
});
