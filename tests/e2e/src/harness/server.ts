/**
 * Test harness for the run tests: prepares the e2e database, runs the real API (`main.ts`,
 * built) and puts a proxy in front of it that can record, hold and cut event streams.
 *
 *   browser -> next start -> this proxy -> API -> PostgreSQL
 *
 * It reads no environment variables itself; the API child inherits the ones Playwright set.
 * Before any reset it checks the database target Playwright describes in its settings, and
 * `e2e-reset.ts` checks the name again on the connection that drops the tables.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface Settings {
  readonly proxyPort: number;
  readonly apiPort: number;
  readonly scenarios: string;
  /** The API's rate-limit settings for every start, unless a restart lowers some of them. */
  readonly rateLimits: Readonly<Record<string, string>>;
  readonly target: { readonly hosts: readonly string[]; readonly names: readonly string[] };
}

export interface StreamRecord {
  readonly sessionId: string;
  readonly query: string;
  readonly lastEventId: string | null;
  status: number | null;
  ids: number[];
  keepalives: number;
  open: boolean;
}

const API_DIR = fileURLToPath(new URL('../../../../apps/api', import.meta.url));
/** Built beside, not over, the normal output, so a running `pnpm start` is left alone. */
const OUT_DIR = 'dist/e2e';
const EVENTS_PATH = /^\/api\/v1\/sessions\/(ses_[0-9a-f]+)\/events(\?.*)?$/;
const CONTROL_PREFIX = '/__harness/';

const settings = JSON.parse(
  Buffer.from(process.argv[2] ?? '', 'base64url').toString('utf8'),
) as Settings;
const scenarioFile = path.join(mkdtempSync(path.join(tmpdir(), 'caselens-e2e-')), 'scenarios.env');

function runToCompletion(args: readonly string[]): void {
  const result = spawnSync(process.execPath, args, { cwd: API_DIR, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`harness step failed: node ${args.join(' ')}`);
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);
const E2E_DATABASE_NAME = /^[a-z0-9_]+_e2e$/;

/**
 * A reset drops every table, so it runs only against an e2e database on this machine. The
 * targets are the hosts and names of the URLs Playwright gives the API child, without credentials.
 */
function refusalToReset(): string | null {
  const { hosts, names } = settings.target;
  if (hosts.length === 0 || names.length === 0) return 'no database target was given';
  const remote = hosts.find((host) => !LOOPBACK_HOSTS.has(host));
  if (remote !== undefined) return `the database host ${remote} is not this machine`;
  const other = names.find((name) => !E2E_DATABASE_NAME.test(name));
  if (other !== undefined) return `the database ${other} is not an e2e database`;
  return null;
}

/** With `history`, the seeded closed case gets a past that a test can replay. */
function resetDatabase({ history }: { readonly history: boolean }): void {
  const refusal = refusalToReset();
  if (refusal !== null) throw new Error(`harness: database reset refused: ${refusal}`);
  runToCompletion([
    '--env-file-if-exists=../../.env',
    'node_modules/tsx/dist/cli.mjs',
    'src/scripts/e2e-reset.ts',
    ...(history ? ['--history'] : []),
  ]);
}

let api: ChildProcess | undefined;
let scenarios = settings.scenarios;
let rateLimits = settings.rateLimits;
/** Set by a restart with `killSwitch=on`; every other restart and reset turns it off. */
let modelCallsOff = false;
let ready = false;

const RATE_LIMIT_SETTING = /^RATE_LIMIT_[A-Z_]{1,64}$/;
const RATE_LIMIT_VALUE = /^[1-9][0-9]{0,6}$/;

/** `NAME=value` pairs separated by commas, over the defaults; `null` if any pair is malformed. */
function lowered(param: string | null): Readonly<Record<string, string>> | null {
  if (param === null || param === '') return settings.rateLimits;
  const pairs = param.split(',').map((pair) => pair.split('='));
  const valid = pairs.every(
    (pair): pair is [string, string] =>
      pair.length === 2 &&
      RATE_LIMIT_SETTING.test(pair[0] ?? '') &&
      RATE_LIMIT_VALUE.test(pair[1] ?? ''),
  );
  return valid ? { ...settings.rateLimits, ...Object.fromEntries(pairs) } : null;
}

async function healthy(): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (api?.exitCode !== null) throw new Error('the API exited while starting');
    try {
      const url = `http://127.0.0.1:${String(settings.apiPort)}/api/v1/readyz`;
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('the API did not become ready');
}

async function startApi(): Promise<void> {
  const limits = Object.entries(rateLimits).map(([name, value]) => `${name}=${value}\n`);
  const killSwitch = modelCallsOff ? ['AGENT_KILL_SWITCH=on\n'] : [];
  writeFileSync(
    scenarioFile,
    [`AGENT_FAKE_SCENARIOS=${scenarios}\n`, ...limits, ...killSwitch].join(''),
  );
  api = spawn(
    process.execPath,
    ['--env-file-if-exists=../../.env', `--env-file=${scenarioFile}`, `${OUT_DIR}/main.js`],
    { cwd: API_DIR, stdio: 'inherit' },
  );
  await healthy();
  ready = true;
}

/** A crash, not a shutdown: nothing gets the chance to mark the active runs. */
async function killApi(): Promise<void> {
  ready = false;
  const child = api;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    child.once('exit', () => {
      resolve();
    });
    child.kill('SIGKILL');
  });
}

const records: StreamRecord[] = [];
const cuts = new Map<StreamRecord, () => void>();
const holds = new Map<string, { readonly released: Promise<void>; release(): void }>();

function observe(record: StreamRecord): (chunk: Buffer) => void {
  let pending = '';
  return (chunk) => {
    pending += chunk.toString('utf8');
    const blocks = pending.split('\n\n');
    pending = blocks.pop() ?? '';
    for (const block of blocks) {
      if (block.startsWith(':')) record.keepalives += 1;
      const id = /^id: (\d+)$/m.exec(block);
      if (id) record.ids.push(Number(id[1]));
    }
  };
}

function forward(incoming: IncomingMessage, outgoing: ServerResponse, record?: StreamRecord): void {
  const upstream = request({
    host: '127.0.0.1',
    port: settings.apiPort,
    method: incoming.method,
    path: incoming.url,
    headers: incoming.headers,
  });
  upstream.on('response', (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    if (record) {
      record.status = response.statusCode ?? null;
      response.on('data', observe(record));
    }
    response.pipe(outgoing);
    response.on('error', () => outgoing.destroy());
  });
  upstream.on('error', () => {
    if (outgoing.headersSent) {
      outgoing.destroy();
      return;
    }
    if (record) record.status = 502;
    outgoing.writeHead(502).end();
  });
  outgoing.on('close', () => {
    upstream.destroy();
    if (record) {
      record.open = false;
      cuts.delete(record);
    }
  });
  if (record) cuts.set(record, () => outgoing.socket?.destroy());
  incoming.pipe(upstream);
}

async function proxy(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
  const events = EVENTS_PATH.exec(incoming.url ?? '');
  if (!events) {
    forward(incoming, outgoing);
    return;
  }
  const sessionId = events[1] ?? '';
  await holds.get(sessionId)?.released;
  if (outgoing.destroyed) return;
  const lastEventId = incoming.headers['last-event-id'];
  const record: StreamRecord = {
    sessionId,
    query: events[2] ?? '',
    lastEventId: typeof lastEventId === 'string' ? lastEventId : null,
    status: null,
    ids: [],
    keepalives: 0,
    open: true,
  };
  records.push(record);
  forward(incoming, outgoing, record);
}

async function control(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
  const url = new URL(incoming.url ?? '/', 'http://harness');
  const action = url.pathname.slice(CONTROL_PREFIX.length);
  const sessionId = url.searchParams.get('session') ?? '';
  const answer = (body: unknown, status = 200) => {
    outgoing.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  };
  switch (action) {
    case 'ready':
      answer({ ready }, ready ? 200 : 503);
      return;
    case 'streams':
      answer(records.filter((record) => record.sessionId === sessionId));
      return;
    case 'hold': {
      const gate = Promise.withResolvers<undefined>();
      holds.set(sessionId, {
        released: gate.promise,
        release: () => {
          gate.resolve(undefined);
        },
      });
      answer({});
      return;
    }
    case 'release':
      holds.get(sessionId)?.release();
      holds.delete(sessionId);
      answer({});
      return;
    case 'drop': {
      const open = [...cuts].filter(([record]) => record.sessionId === sessionId);
      for (const [, cut] of open) cut();
      answer({ dropped: open.length });
      return;
    }
    case 'restart': {
      const limits = lowered(url.searchParams.get('rateLimits'));
      if (limits === null) {
        answer({ refused: 'rateLimits takes RATE_LIMIT_<NAME>=<positive integer> pairs' }, 400);
        return;
      }
      rateLimits = limits;
      scenarios = url.searchParams.get('scenarios') ?? settings.scenarios;
      modelCallsOff = url.searchParams.get('killSwitch') === 'on';
      await killApi();
      await startApi();
      answer({});
      return;
    }
    case 'reset': {
      const refusal = refusalToReset();
      if (refusal !== null) {
        answer({ refused: refusal }, 403);
        return;
      }
      scenarios = url.searchParams.get('scenarios') ?? settings.scenarios;
      rateLimits = settings.rateLimits;
      modelCallsOff = false;
      await killApi();
      resetDatabase({ history: url.searchParams.get('history') === 'true' });
      await startApi();
      answer({});
      return;
    }
    default:
      answer({}, 404);
  }
}

resetDatabase({ history: false });
runToCompletion(['node_modules/tsup/dist/cli-default.js', '--out-dir', OUT_DIR]);

const server = createServer((incoming, outgoing) => {
  const handler = incoming.url?.startsWith(CONTROL_PREFIX) ? control : proxy;
  handler(incoming, outgoing).catch((error: unknown) => {
    process.stderr.write(`harness: ${String(error)}\n`);
    outgoing.destroy();
  });
});
server.listen(settings.proxyPort, '127.0.0.1');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void killApi().finally(() => process.exit(0));
  });
}
process.once('exit', () => {
  api?.kill('SIGKILL');
});

await startApi();
