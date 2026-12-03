import { spawn } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

const HOOKS = path.join(REPO_ROOT, '.claude', 'hooks');
const IN_GIT = existsSync(path.join(REPO_ROOT, '.git'));

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(script: string, input: string, hooks = HOOKS): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(hooks, script)]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

const contextOf = (result: Run, event: string): string => {
  const { hookSpecificOutput } = JSON.parse(result.stdout) as {
    hookSpecificOutput: { hookEventName: string; additionalContext: string };
  };
  expect(hookSpecificOutput.hookEventName).toBe(event);
  return hookSpecificOutput.additionalContext;
};

const temporary: string[] = [];
const junctions: string[] = [];
afterAll(() => {
  // Remove the links first, so that nothing recurses into the real node_modules.
  for (const link of junctions) unlinkSync(link);
  for (const directory of temporary) rmSync(directory, { recursive: true, force: true });
});

function temporaryDirectory(prefix: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), prefix));
  temporary.push(directory);
  return directory;
}

function write(root: string, relative: string, content: string): string {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

describe('session-context', () => {
  const start = (cwd: string) =>
    JSON.stringify({ session_id: 't', cwd, hook_event_name: 'SessionStart', source: 'startup' });

  it('names the workspaces, root scripts and entry points briefly', async () => {
    const { code, stdout } = await run('session-context.mjs', start(REPO_ROOT));

    expect(code).toBe(0);
    expect(stdout).toContain('apps/{api,web}');
    expect(stdout).toContain('check:boundaries');
    expect(stdout).toContain('docs/claude-code/README.md');
    if (IN_GIT) expect(stdout).toMatch(/Git: branch \S+, \d+ changed paths\./);
    expect(stdout.length).toBeLessThanOrEqual(2001);
  });

  it('works in a copy outside git and shows no file contents or names', async () => {
    const root = temporaryDirectory('caselens session (copy) ');
    cpSync(HOOKS, path.join(root, '.claude', 'hooks'), { recursive: true });
    write(root, 'package.json', JSON.stringify({ scripts: { test: 'secret-command-marker' } }));
    write(root, '.env', 'KEY=secret-value-marker\n');
    for (const group of ['apps', 'packages', 'tests']) {
      write(root, `${group}/one/package.json`, '{}');
    }

    const result = await run(
      'session-context.mjs',
      start(root),
      path.join(root, '.claude', 'hooks'),
    );

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('apps/{one}; packages/{one}; tests/{one}');
    expect(result.stdout).toContain('Root scripts (pnpm <name>): test.');
    expect(result.stdout).not.toMatch(/marker|\.env/);
  });

  it.each(['', 'not json'])('adds nothing and stays harmless for the input %j', async (input) => {
    const result = await run('session-context.mjs', input);

    expect(result).toMatchObject({ code: 0, stdout: '' });
  });
});

describe('format-edited', () => {
  const UNFORMATTED = 'export const  value = {a:1,\n   b:"two"}\n';
  const FORMATTED = "export const value = { a: 1, b: 'two' };\n";
  let root = '';
  let hooks = '';

  beforeAll(() => {
    root = temporaryDirectory('caselens format (copy) ');
    hooks = path.join(root, '.claude', 'hooks');
    cpSync(HOOKS, hooks, { recursive: true });
    for (const file of ['package.json', '.gitignore']) {
      copyFileSync(path.join(REPO_ROOT, file), path.join(root, file));
    }
    // The preset itself: pnpm's relative links don't resolve through the junction below.
    copyFileSync(
      path.join(REPO_ROOT, 'packages', 'config', 'prettier', 'index.js'),
      path.join(root, 'prettier.config.js'),
    );
    write(root, '.prettierignore', 'kept/\n');
    const link = path.join(root, 'node_modules');
    symlinkSync(path.join(REPO_ROOT, 'node_modules'), link, 'junction');
    junctions.push(link);
  });

  const edited = (file: string, tool = 'Edit') =>
    run(
      'format-edited.mjs',
      JSON.stringify({
        cwd: root,
        hook_event_name: 'PostToolUse',
        tool_name: tool,
        tool_input: { file_path: file },
      }),
      hooks,
    );

  it('formats the edited file and no other, given a Windows path with spaces', async () => {
    const target = write(root, 'src/with space/edited.ts', UNFORMATTED);
    const neighbour = write(root, 'src/with space/neighbour.ts', UNFORMATTED);

    const result = await edited(target.replaceAll('/', '\\'));

    expect(result.code).toBe(0);
    expect(readFileSync(target, 'utf8')).toBe(FORMATTED);
    expect(readFileSync(neighbour, 'utf8')).toBe(UNFORMATTED);
    expect(contextOf(result, 'PostToolUse')).toContain('src/with space/edited.ts');
  });

  it('says nothing and writes nothing for a formatted file', async () => {
    const target = write(root, 'src/clean.ts', FORMATTED);
    const before = statSync(target).mtimeMs;

    const result = await edited(target, 'Write');

    expect(result).toMatchObject({ code: 0, stdout: '' });
    expect(statSync(target).mtimeMs).toBe(before);
  });

  const JSON_TEXT = '{"a":1,\n"b":[1,2]}\n';
  it.each([
    ['a path in .prettierignore', 'kept/vendored.ts', UNFORMATTED],
    ['a path in .gitignore', 'dist/built.ts', UNFORMATTED],
    ['a migration, even without an ignore entry', 'packages/db/migrations/meta/x.json', JSON_TEXT],
    ['a snapshot, even without an ignore entry', 'src/__snapshots__/x.json', JSON_TEXT],
    ['the lockfile, even without an ignore entry', 'pnpm-lock.yaml', 'a:    1\n'],
    ['an environment file', '.env.local.json', JSON_TEXT],
    ['a file type it does not format', 'src/notes.txt', UNFORMATTED],
    ['a very large file', 'src/large.ts', UNFORMATTED + '//\n'.repeat(80_000)],
  ])('leaves %s alone', async (_label, relative, content) => {
    const target = write(root, relative, content);

    const result = await edited(target);

    expect(result).toMatchObject({ code: 0, stdout: '', stderr: '' });
    expect(readFileSync(target, 'utf8')).toBe(content);
  });

  it('leaves a file outside the repository alone', async () => {
    const target = write(temporaryDirectory('caselens outside '), 'other.ts', UNFORMATTED);

    const result = await edited(target);

    expect(result).toMatchObject({ code: 0, stdout: '', stderr: '' });
    expect(readFileSync(target, 'utf8')).toBe(UNFORMATTED);
  });

  it('reports a file it cannot parse without touching it or failing', async () => {
    const broken = 'export const = secret-marker {\n';
    const target = write(root, 'src/broken.ts', broken);

    const result = await edited(target);

    expect(result).toMatchObject({ code: 0, stdout: '' });
    expect(result.stderr).toBe('format-edited: did not format src/broken.ts\n');
    expect(readFileSync(target, 'utf8')).toBe(broken);
  });

  it.each(['', 'not json', '{}'])('stays harmless for the input %j', async (input) => {
    const result = await run('format-edited.mjs', input, hooks);

    expect(result).toMatchObject({ code: 0, stdout: '' });
  });
});

describe('validation-reminder', () => {
  function session() {
    const scratch = temporaryDirectory('caselens reminder ');
    const send = (event: string, fields: Record<string, unknown>) =>
      run(
        'validation-reminder.mjs',
        JSON.stringify({
          cwd: REPO_ROOT,
          scratchpad_dir: scratch,
          hook_event_name: event,
          ...fields,
        }),
      );
    return {
      edit: (relative: string) =>
        send('PostToolUse', {
          tool_name: 'Edit',
          tool_input: { file_path: `${REPO_ROOT}/${relative}`.replaceAll('/', '\\') },
        }),
      shell: (command: string, tool = 'Bash') =>
        send('PostToolUse', { tool_name: tool, tool_input: { command } }),
      failed: (command: string) =>
        send('PostToolUseFailure', { tool_name: 'Bash', tool_input: { command } }),
      stop: (fields: Record<string, unknown> = {}) =>
        send('Stop', { stop_hook_active: false, background_tasks: [], ...fields }),
    };
  }

  it('reminds once when code changed and no check ran', async () => {
    const { edit, stop } = session();
    await edit('apps/api/src/app.ts');
    await edit('apps/web/src/shared/lib/providers.tsx');

    const first = await stop();
    const second = await stop();

    expect(first.code).toBe(0);
    expect(contextOf(first, 'Stop')).toContain('2 code edits');
    expect(second).toMatchObject({ code: 0, stdout: '' });
  });

  it('reminds again after a new edit', async () => {
    const { edit, stop } = session();
    await edit('apps/api/src/app.ts');
    await stop();
    await edit('apps/api/src/app.ts');

    expect(contextOf(await stop(), 'Stop')).toContain('1 code edits');
  });

  it.concurrent.each([
    'pnpm test',
    'pnpm test --force',
    'pnpm typecheck 2>&1 | tail -3',
    'cd apps/web && pnpm lint',
    'pnpm check:boundaries',
    'pnpm --filter @caselens/api test:integration',
    'pnpm --filter @caselens/repo-tests exec vitest run src/x.test.ts',
    'pnpm build; echo done',
  ])('counts %j as a check', async (command) => {
    const { edit, shell, stop } = session();
    await edit('apps/api/src/app.ts');
    await shell(command);

    expect(await stop()).toMatchObject({ code: 0, stdout: '' });
  });

  it.concurrent.each([
    'git status',
    'pnpm dev',
    'pnpm format:check',
    'pnpm lint:fix',
    'pnpm add -D vitest',
    'pnpm view eslint time',
    'echo test',
  ])('does not count %j as a check', async (command) => {
    const { edit, shell, stop } = session();
    await edit('apps/api/src/app.ts');
    await shell(command, 'PowerShell');

    expect(contextOf(await stop(), 'Stop')).toContain('no check run since');
  });

  it('counts a check that failed', async () => {
    const { edit, failed, stop } = session();
    await edit('apps/api/src/app.ts');
    await failed('pnpm test');

    expect(await stop()).toMatchObject({ code: 0, stdout: '' });
  });

  it('ignores documents and files outside the repository', async () => {
    const { edit, stop } = session();
    await edit('README.md');
    await edit('../elsewhere/file.ts');

    expect(await stop()).toMatchObject({ code: 0, stdout: '' });
  });

  it.each([
    ['it is already continuing', { stop_hook_active: true }],
    ['background work is running', { background_tasks: [{ id: 'a', status: 'running' }] }],
  ])('does not remind while %s', async (_label, fields) => {
    const { edit, stop } = session();
    await edit('apps/api/src/app.ts');

    expect(await stop(fields)).toMatchObject({ code: 0, stdout: '' });
  });

  it.each([
    '',
    'not json',
    '{}',
    JSON.stringify({ hook_event_name: 'Stop' }),
    JSON.stringify({ hook_event_name: 'Stop', scratchpad_dir: 'relative' }),
  ])('never blocks, even for the input %j', async (input) => {
    const result = await run('validation-reminder.mjs', input);

    expect(result).toMatchObject({ code: 0, stdout: '' });
  });
});

describe('.claude/settings.json session hooks', () => {
  interface Entry {
    matcher?: string;
    hooks: { args: string[]; onFailure?: string }[];
  }

  const wired = (event: string): string[] => {
    const { hooks } = JSON.parse(
      readFileSync(path.join(REPO_ROOT, '.claude', 'settings.json'), 'utf8'),
    ) as { hooks: Record<string, Entry[] | undefined> };
    return (hooks[event] ?? []).flatMap((entry) =>
      entry.hooks.map((hook) => `${entry.matcher ?? ''} ${path.basename(hook.args[0] ?? '')}`),
    );
  };

  it('wires context, formatting and the reminder, and nothing on dropped events', () => {
    expect(wired('SessionStart')).toEqual(['startup|resume|clear|compact session-context.mjs']);
    expect(wired('PostToolUse')).toEqual([
      'Bash|PowerShell check-workspace.mjs',
      'Bash|PowerShell validation-reminder.mjs',
      'Edit|Write format-edited.mjs',
      'Edit|Write validation-reminder.mjs',
    ]);
    expect(wired('PostToolUseFailure')).toEqual([
      'Bash|PowerShell check-workspace.mjs',
      'Bash|PowerShell validation-reminder.mjs',
    ]);
    expect(wired('Stop')).toEqual([' validation-reminder.mjs']);
    expect(wired('UserPromptSubmit')).toEqual([]);
    expect(wired('SessionEnd')).toEqual([]);
  });
});
