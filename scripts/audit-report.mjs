#!/usr/bin/env node
/**
 * Runs `pnpm audit --json`, classifies the outcome and writes the GitHub job summary.
 *
 *   node scripts/audit-report.mjs [options] [-- <command> [args...]]
 *
 * Options (all optional):
 *   --level <low|moderate|high|critical>  advisories at or above it fail the job (default high)
 *   --attempts <1-10>                     tries before the audit counts as unavailable (default 3)
 *   --retry-base-ms <0-60000>             first backoff, doubled each retry (default 5000)
 *   --timeout-ms <1000-600000>            per-attempt timeout (default 120000)
 *   --event <name>                        github.event_name; `pull_request` makes an unavailable
 *                                         audit non-blocking
 *   --summary-file <path>                 job summary file; without it the summary goes to stdout
 *   -- <command> [args...]                replaces the default `pnpm audit --json` (tests only)
 *
 * Exit codes:
 *   0  clean, or findings only below the level (listed, not failing),
 *      or the audit was unavailable on a pull_request run (warning only)
 *   1  at least one advisory at or above the level
 *   2  the audit was unavailable (registry, network, empty or malformed output)
 *   3  invalid arguments
 *
 * Advisory data comes from the registry and is untrusted. It is never logged or placed in
 * a workflow command. Identifiers are validated; free text goes into inline code spans
 * after control characters, newlines and backticks are removed; links are built from the
 * validated GHSA id only.
 */
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** Severities pnpm reports, lowest first. Anything else ranks above `critical`. */
const SEVERITIES = ['info', 'low', 'moderate', 'high', 'critical'];
const FAIL_LEVELS = ['low', 'moderate', 'high', 'critical'];
const UNKNOWN_RANK = SEVERITIES.length;

const GHSA_ID = /^GHSA(?:-[2-9cfghjmpqrvwx]{4}){3}$/;
const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
const VERSION_RANGE = /^[0-9A-Za-z<>=^~.*|+\s-]{1,100}$/;
const DEPENDENCY_PATH = /^[A-Za-z0-9@._~/-]+(?:>[A-Za-z0-9@._~/-]+)*$/;
const ERROR_CODE = /^[A-Z0-9_]{1,64}$/;
const EVENT_NAME = /^[a-z_]{1,40}$/;

const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const MAX_LISTED_IDS = 10;

/**
 * @typedef {{
 *   severity: string,
 *   rank: number,
 *   moduleName: string | null,
 *   id: string | null,
 *   title: string,
 *   vulnerable: string | null,
 *   patched: string | null,
 *   path: string | null,
 * }} Advisory
 * @typedef {{ kind: 'report', advisories: Advisory[], totalDependencies: number | null, reportedCounts: Record<string, number> }
 *   | { kind: 'unavailable', reason: string, code: string | null }} Parsed
 */

/**
 * C0 and C1 controls, the line and paragraph separators and the bidirectional overrides.
 * @param {number} codePoint
 */
function isStrippedCodePoint(codePoint) {
  return (
    codePoint <= 0x1f ||
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    codePoint === 0x2028 ||
    codePoint === 0x2029 ||
    (codePoint >= 0x202a && codePoint <= 0x202e) ||
    (codePoint >= 0x2066 && codePoint <= 0x2069)
  );
}

/**
 * Removes control and bidirectional-override characters, collapses whitespace, truncates.
 * @param {unknown} value
 * @param {number} max
 */
export function sanitizeText(value, max) {
  if (typeof value !== 'string') return '';
  const cleaned = Array.from(value, (character) =>
    isStrippedCodePoint(character.codePointAt(0) ?? 0) ? ' ' : character,
  )
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

/**
 * Inline code span for untrusted text: a code span renders `<script>`, links, emphasis and
 * `$(...)` literally. Backticks are the only way out of one, so they are replaced.
 * @param {string} text
 */
export function codeSpan(text) {
  return text === '' ? '(none)' : `\`${text.replace(/`/g, "'")}\``;
}

/**
 * Workflow-command data encoding, as in actions/toolkit `escapeData`.
 * @param {string} value
 */
export function encodeCommandData(value) {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/**
 * Workflow-command property encoding, as in actions/toolkit `escapeProperty`.
 * @param {string} value
 */
export function encodeCommandProperty(value) {
  return encodeCommandData(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

/**
 * @param {'error' | 'warning' | 'notice'} kind
 * @param {string} title fixed text only
 * @param {string} message fixed text plus validated identifiers only
 */
function annotation(kind, title, message) {
  return `::${kind} title=${encodeCommandProperty(title)}::${encodeCommandData(message)}`;
}

/** @param {unknown} value */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {RegExp} pattern
 * @returns {string | null}
 */
function validated(value, pattern) {
  return typeof value === 'string' && pattern.test(value) ? value : null;
}

/**
 * @param {unknown} raw
 * @returns {Advisory}
 */
function normalizeAdvisory(raw) {
  const entry = isPlainObject(raw) ? /** @type {Record<string, unknown>} */ (raw) : {};
  const rank = SEVERITIES.indexOf(String(entry['severity']));
  const findings = Array.isArray(entry['findings']) ? entry['findings'] : [];
  const firstFinding = isPlainObject(findings[0])
    ? /** @type {Record<string, unknown>} */ (findings[0])
    : {};
  const paths = Array.isArray(firstFinding['paths']) ? firstFinding['paths'] : [];
  const path = validated(paths[0], DEPENDENCY_PATH);
  return {
    severity: rank === -1 ? 'unknown' : (SEVERITIES[rank] ?? 'unknown'),
    rank: rank === -1 ? UNKNOWN_RANK : rank,
    moduleName: validated(entry['module_name'], PACKAGE_NAME),
    id: validated(entry['github_advisory_id'], GHSA_ID),
    title: sanitizeText(entry['title'], 160),
    vulnerable: validated(entry['vulnerable_versions'], VERSION_RANGE),
    patched: validated(entry['patched_versions'], VERSION_RANGE),
    path: path === null ? null : sanitizeText(path, 200),
  };
}

/**
 * Classifies the stdout of one `pnpm audit --json` run.
 * @param {string} stdout
 * @returns {Parsed}
 */
export function parseAuditOutput(stdout) {
  if (stdout.trim() === '') return { kind: 'unavailable', reason: 'empty-output', code: null };
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return { kind: 'unavailable', reason: 'invalid-json', code: null };
  }
  if (!isPlainObject(parsed)) {
    return { kind: 'unavailable', reason: 'unexpected-shape', code: null };
  }
  const report = /** @type {Record<string, unknown>} */ (parsed);
  if (report['error'] !== undefined) {
    const error = isPlainObject(report['error'])
      ? /** @type {Record<string, unknown>} */ (report['error'])
      : {};
    return {
      kind: 'unavailable',
      reason: 'registry-error',
      code: validated(error['code'], ERROR_CODE),
    };
  }
  const rawAdvisories = report['advisories'];
  if (!isPlainObject(rawAdvisories)) {
    return { kind: 'unavailable', reason: 'unexpected-shape', code: null };
  }
  const values = Object.values(/** @type {Record<string, unknown>} */ (rawAdvisories));
  if (!values.every(isPlainObject)) {
    return { kind: 'unavailable', reason: 'unexpected-shape', code: null };
  }
  const metadata = isPlainObject(report['metadata'])
    ? /** @type {Record<string, unknown>} */ (report['metadata'])
    : {};
  const total = metadata['totalDependencies'];
  const counts = isPlainObject(metadata['vulnerabilities'])
    ? /** @type {Record<string, unknown>} */ (metadata['vulnerabilities'])
    : {};
  /** @type {Record<string, number>} */
  const reportedCounts = {};
  for (const severity of SEVERITIES) {
    const count = counts[severity];
    reportedCounts[severity] =
      typeof count === 'number' && Number.isSafeInteger(count) && count > 0 ? count : 0;
  }
  return {
    kind: 'report',
    advisories: values.map(normalizeAdvisory),
    totalDependencies:
      typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? total : null,
    reportedCounts,
  };
}

/**
 * pnpm's own severity counts must not claim findings at or above the level that the
 * advisory list lacks: that is a truncated or inconsistent report, not a clean one.
 * @param {Extract<Parsed, { kind: 'report' }>} report
 * @param {number} levelRank
 */
export function countsContradictList(report, levelRank) {
  const claimed = SEVERITIES.filter((_, rank) => rank >= levelRank).reduce(
    (sum, severity) => sum + (report.reportedCounts[severity] ?? 0),
    0,
  );
  return claimed > 0 && !report.advisories.some((advisory) => advisory.rank >= levelRank);
}

/**
 * @param {Advisory[]} advisories
 * @param {number} levelRank
 */
export function splitByLevel(advisories, levelRank) {
  const sorted = [...advisories].sort((a, b) => b.rank - a.rank);
  return {
    blocking: sorted.filter((advisory) => advisory.rank >= levelRank),
    below: sorted.filter((advisory) => advisory.rank < levelRank),
  };
}

/** @param {Advisory} advisory */
function advisoryLine(advisory) {
  const parts = [
    `**${advisory.severity}**`,
    advisory.moduleName === null ? '(unrecognised package name)' : codeSpan(advisory.moduleName),
    `affected ${advisory.vulnerable === null ? '(unrecognised range)' : codeSpan(advisory.vulnerable)}`,
    `patched ${advisory.patched === null ? 'none published' : codeSpan(advisory.patched)}`,
    advisory.id === null
      ? 'no valid GHSA id'
      : `[${advisory.id}](https://github.com/advisories/${advisory.id})`,
  ];
  if (advisory.title !== '') parts.push(codeSpan(advisory.title));
  if (advisory.path !== null) parts.push(`example path ${codeSpan(advisory.path)}`);
  return `- ${parts.join(' · ')}`;
}

/**
 * @param {Advisory[]} advisories
 * @returns {string}
 */
function idList(advisories) {
  const ids = advisories.map((advisory) => advisory.id ?? 'unrecognised-id');
  const shown = ids.slice(0, MAX_LISTED_IDS).join(', ');
  return ids.length > MAX_LISTED_IDS ? `${shown} and ${ids.length - MAX_LISTED_IDS} more` : shown;
}

/**
 * @param {number} count
 */
function plural(count) {
  return `${count} ${count === 1 ? 'advisory' : 'advisories'}`;
}

/**
 * Builds the summary, the log lines and the exit code for a parsed outcome.
 * @param {{ parsed: Parsed, level: string, event: string, attempts: number }} input
 * @returns {{ summary: string, log: string[], exitCode: number }}
 */
export function evaluate({ parsed, level, event, attempts }) {
  const levelRank = SEVERITIES.indexOf(level);
  const contradiction = parsed.kind === 'report' && countsContradictList(parsed, levelRank);
  const lines = ['### Dependency audit', ''];
  const policy = `Fail level: ${codeSpan(level)}. Trigger: ${codeSpan(event)}.`;

  if (parsed.kind === 'unavailable' || contradiction) {
    const reason = contradiction
      ? 'inconsistent-report'
      : parsed.kind === 'unavailable'
        ? parsed.reason
        : 'unexpected-shape';
    const code = !contradiction && parsed.kind === 'unavailable' ? parsed.code : null;
    const blocking = event !== 'pull_request';
    lines.push(
      '**Result: AUDIT UNAVAILABLE. This is not a clean result.**',
      '',
      `The audit could not be completed after ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}` +
        ` (reason: ${codeSpan(reason)}${code === null ? '' : `, pnpm error code: ${codeSpan(code)}`}).` +
        ' Nothing is known about vulnerabilities in this lockfile.',
      '',
      blocking
        ? 'This job fails so that an outage is not mistaken for a pass. Re-run it later.'
        : 'Pull-request runs do not block on an unavailable audit. Re-run the job, or rely on the scheduled run.',
      '',
      policy,
    );
    return {
      summary: `${lines.join('\n')}\n`,
      log: [
        annotation(
          blocking ? 'error' : 'warning',
          'Dependency audit unavailable',
          'The advisory audit could not be completed; this is not a clean result. See the job summary.',
        ),
      ],
      exitCode: blocking ? 2 : 0,
    };
  }

  const { blocking, below } = splitByLevel(parsed.advisories, levelRank);
  const dependencies =
    parsed.totalDependencies === null ? 'unknown number of' : String(parsed.totalDependencies);
  const total = parsed.advisories.length;
  /** @type {string[]} */
  const log = [];

  if (blocking.length > 0) {
    lines.push(
      `**Result: FAIL.** ${plural(blocking.length)} at or above ${codeSpan(level)}` +
        (below.length > 0 ? `, and ${plural(below.length)} below it` : '') +
        `. Audited ${dependencies} packages.`,
      '',
      policy,
      '',
      `At or above ${codeSpan(level)} (fail the job):`,
      ...blocking.map(advisoryLine),
    );
    log.push(
      annotation(
        'error',
        'Dependency audit',
        `${plural(blocking.length)} at or above ${level}: ${idList(blocking)}. See the job summary.`,
      ),
    );
  } else if (total === 0) {
    lines.push(
      `**Result: pass.** No known advisories. Audited ${dependencies} packages.`,
      '',
      policy,
    );
  } else {
    lines.push(
      `**Result: pass.** ${plural(below.length)} below ${codeSpan(level)}, listed but not failing. Audited ${dependencies} packages.`,
      '',
      policy,
    );
  }
  if (below.length > 0) {
    lines.push('', `Below ${codeSpan(level)} (do not fail the job):`, ...below.map(advisoryLine));
    log.push(
      annotation(
        'warning',
        'Dependency audit',
        `${plural(below.length)} below ${level}: ${idList(below)}. See the job summary.`,
      ),
    );
  }
  return { summary: `${lines.join('\n')}\n`, log, exitCode: blocking.length > 0 ? 1 : 0 };
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {number} timeoutMs
 * @returns {Promise<string | null>} stdout, or null when the process could not run
 */
function runOnce(command, args, timeoutMs) {
  return new Promise((resolve) => {
    // Only the built-in `pnpm` needs a shell, and only on Windows (pnpm.cmd). The arguments
    // come from this repository's workflow or tests, never from advisory data.
    const child =
      process.platform === 'win32' && command === 'pnpm'
        ? spawn([command, ...args].join(' '), {
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout: timeoutMs,
            shell: true,
          })
        : spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: timeoutMs });
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    child.stdout.on('data', (/** @type {Buffer} */ chunk) => {
      size += chunk.length;
      if (size <= MAX_OUTPUT_BYTES) chunks.push(chunk);
    });
    child.on('error', () => resolve(null));
    child.on('close', () =>
      resolve(size > MAX_OUTPUT_BYTES ? null : Buffer.concat(chunks).toString('utf8')),
    );
  });
}

/**
 * @param {string | undefined} raw
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number | null}
 */
function integerSetting(raw, fallback, min, max) {
  if (raw === undefined) return fallback;
  const value = /^[0-9]{1,9}$/.test(raw) ? Number(raw) : Number.NaN;
  return Number.isInteger(value) && value >= min && value <= max ? value : null;
}

const USAGE =
  'audit-report: invalid arguments. Usage: audit-report.mjs [--level low|moderate|high|critical] ' +
  '[--attempts 1-10] [--retry-base-ms 0-60000] [--timeout-ms 1000-600000] [--event <name>] ' +
  '[--summary-file <path>] [-- <command> [args...]]';

/**
 * @param {string[]} argv arguments after the script path
 * @returns {Promise<number>} the exit code
 */
export async function main(argv) {
  /** @type {ReturnType<typeof parseArgs>} */
  let cli;
  try {
    cli = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        level: { type: 'string' },
        attempts: { type: 'string' },
        'retry-base-ms': { type: 'string' },
        'timeout-ms': { type: 'string' },
        event: { type: 'string' },
        'summary-file': { type: 'string' },
      },
    });
  } catch {
    console.error(USAGE);
    return 3;
  }
  const values = /** @type {Record<string, string | undefined>} */ (cli.values);
  const positionals = cli.positionals;
  const level = values['level'] ?? 'high';
  const attempts = integerSetting(values['attempts'], 3, 1, 10);
  const baseMs = integerSetting(values['retry-base-ms'], 5000, 0, 60_000);
  const timeoutMs = integerSetting(values['timeout-ms'], 120_000, 1000, 600_000);
  const [command, ...args] = positionals.length > 0 ? positionals : ['pnpm', 'audit', '--json'];
  if (
    command === undefined ||
    !FAIL_LEVELS.includes(level) ||
    attempts === null ||
    baseMs === null ||
    timeoutMs === null
  ) {
    console.error(USAGE);
    return 3;
  }
  const event = validated(values['event'], EVENT_NAME) ?? 'unknown';

  /** @type {Parsed} */
  let parsed = { kind: 'unavailable', reason: 'not-run', code: null };
  let used = 0;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    used = attempt;
    const output = await runOnce(command, args, timeoutMs);
    parsed =
      output === null
        ? { kind: 'unavailable', reason: 'could-not-run', code: null }
        : parseAuditOutput(output);
    if (parsed.kind === 'report') break;
    console.log(
      `Audit attempt ${attempt} of ${attempts} produced no usable report (${parsed.reason}).`,
    );
    if (attempt < attempts) await sleep(baseMs * 2 ** (attempt - 1));
  }

  const result = evaluate({ parsed, level, event, attempts: used });
  for (const line of result.log) console.log(line);
  const summaryFile = values['summary-file'];
  if (summaryFile) appendFileSync(summaryFile, result.summary);
  else console.log(result.summary);
  return result.exitCode;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
