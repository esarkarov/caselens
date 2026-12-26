import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

import { REPO_ROOT, readInput } from './hook-io.mjs';

const SCRIPTS = [
  'dev',
  'format:check',
  'lint',
  'typecheck',
  'test',
  'check:boundaries',
  'db:up',
  'db:migrate',
  'test:integration',
  'build',
  'test:e2e',
];
const MAX_LENGTH = 2000;

/** @param {string} group */
function workspaces(group) {
  const names = readdirSync(`${REPO_ROOT}/${group}`)
    .filter((name) => existsSync(`${REPO_ROOT}/${group}/${name}/package.json`))
    .sort();
  return `${group}/{${names.join(',')}}`;
}

function rootScripts() {
  const { scripts } = Object(JSON.parse(readFileSync(`${REPO_ROOT}/package.json`, 'utf8')));
  return SCRIPTS.filter((name) => name in Object(scripts)).join(', ');
}

/** @returns {string | null} branch and number of changed paths, never their names */
function gitState() {
  const { status, stdout } = spawnSync(
    'git',
    ['--no-optional-locks', '-C', REPO_ROOT, 'status', '--porcelain=v1', '--branch'],
    { encoding: 'utf8', timeout: 3000 },
  );
  if (status !== 0) return null;
  const [head = '', ...changes] = stdout.split('\n').filter((line) => line !== '');
  const name = /^## (?:No commits yet on )?(.+?)(?:\.\.\.| \[|$)/.exec(head)?.[1] ?? 'unknown';
  const branch = name === 'HEAD (no branch)' ? '(detached)' : name;
  return `Git: branch ${branch.slice(0, 80)}, ${String(changes.length)} changed paths.`;
}

try {
  await readInput();
  const lines = [
    'CaseLens, from .claude/hooks/session-context.mjs:',
    `Workspaces: ${['apps', 'packages', 'tests'].map(workspaces).join('; ')}.`,
    `Root scripts (pnpm <name>): ${rootScripts()}.`,
    gitState(),
    'Conventions: root CLAUDE.md and the CLAUDE.md of each app. The owner runs every git write.',
    'Entry points: docs/claude-code/README.md (agents, skills, hooks), docs/claude-code/architecture-principles.md, docs/adr/.',
  ];
  process.stdout.write(`${lines.filter(Boolean).join('\n').slice(0, MAX_LENGTH)}\n`);
} catch {
  process.stderr.write('session-context: no context was added\n');
}
