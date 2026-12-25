import path from 'node:path';

/** @typedef {{ decision: 'deny' | 'ask', reason: string }} Verdict */
/**
 * @typedef {{
 *   tool_name: string,
 *   tool_input: Record<string, unknown>,
 *   cwd: string,
 *   scratchpad_dir?: unknown,
 * }} Payload
 */

/**
 * Accepts Windows, Git Bash and POSIX spellings, on any platform.
 * @param {string} value
 * @returns {string}
 */
export function normalizePath(value) {
  let text = value.replaceAll('\\', '/').replace(/^\/\/\?\//, '');
  const gitBash = /^\/([a-zA-Z])(?=\/|$)/.exec(text);
  if (gitBash) text = `${String(gitBash[1])}:${text.slice(2) || '/'}`;
  const drive = /^[a-zA-Z]:/.exec(text)?.[0] ?? '';
  const rest = text.slice(drive.length);
  if (rest === '') return drive === '' ? '' : `${drive.toLowerCase()}/`;
  const normalized = path.posix.normalize(drive === '' ? rest : `/${rest}`);
  const trimmed = normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
  return `${drive.toLowerCase()}${trimmed}`;
}

export const REPO_ROOT = normalizePath(path.resolve(import.meta.dirname, '..', '..'));

/** @param {string} value */
export const isAbsolutePath = (value) => /^([\\/]|[a-zA-Z]:)/.test(value);

/**
 * @param {string} base normalized absolute directory
 * @param {string} target
 */
export function resolvePath(base, target) {
  return normalizePath(isAbsolutePath(target) ? target : `${base}/${target}`);
}

/** @param {string} value */
const comparable = (value) =>
  /^[a-z]:/i.test(value) || process.platform === 'win32' ? value.toLowerCase() : value;

/**
 * @param {string} parent
 * @param {string} child
 * @returns {boolean} whether child is parent or lies below it
 */
export function isInside(parent, child) {
  const above = comparable(parent).replace(/\/$/, '');
  const below = comparable(child).replace(/\/$/, '');
  return below === above || below.startsWith(`${above}/`);
}

/**
 * @param {string} absolute normalized path
 * @returns {string | null} the path below the repository root, or null outside it
 */
export function relativeToRoot(absolute) {
  return isInside(REPO_ROOT, absolute) ? absolute.slice(REPO_ROOT.length + 1) : null;
}

/**
 * Windows opens `.ENV`, `.env.` and `.env::$DATA` as `.env`.
 * @param {string} value a path or file name
 */
export function fileName(value) {
  const last = value.split(/[\\/]/).at(-1) ?? '';
  return (last.split(':')[0] ?? '').replace(/[. ]+$/, '').toLowerCase();
}

/** @param {string} value */
export function isSecretEnvFile(value) {
  const name = fileName(value);
  return name === '.env' || (name.startsWith('.env.') && name !== '.env.example');
}

export const RELEASE_AGE = /minimum[-_]?release[-_]?age/i;

/** @returns {Promise<unknown>} */
export async function readInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('the hook payload is not valid JSON');
  }
}

/** @returns {Promise<Payload>} */
export async function readPayload() {
  const payload = await readInput();
  const { tool_name: name, tool_input: input, cwd } = Object(payload);
  if (typeof name !== 'string' || typeof input !== 'object' || input === null) {
    throw new Error('the hook payload has no tool name or input');
  }
  if (typeof cwd !== 'string' || cwd === '') {
    throw new Error('the hook payload has no working directory');
  }
  return /** @type {Payload} */ (payload);
}

/**
 * Runs a PreToolUse guard. Any failure exits 2, which blocks the call.
 * @param {string} guard
 * @param {(payload: Payload) => Verdict | null} decide
 */
export async function runGuard(guard, decide) {
  process.exitCode = 2;
  try {
    const verdict = decide(await readPayload());
    if (verdict) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: verdict.decision,
            permissionDecisionReason: `${guard}: ${verdict.reason}`,
          },
        }),
      );
    }
    process.exitCode = 0;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error';
    process.stderr.write(`${guard} could not check this call, so it is blocked: ${reason}\n`);
  }
}

/**
 * @param {readonly Verdict[]} verdicts
 * @returns {Verdict | null} the first denial, else the first question
 */
export function strictest(verdicts) {
  return verdicts.find((verdict) => verdict.decision === 'deny') ?? verdicts[0] ?? null;
}
