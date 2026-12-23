import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

interface PackageJson {
  name: string;
  packageManager?: string;
  engines?: Record<string, string>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

function readPackageJson(relative: string): PackageJson {
  return JSON.parse(readFileSync(path.join(REPO_ROOT, relative), 'utf8')) as PackageJson;
}

const WORKSPACE_DIRS = ['apps', 'packages', 'tests'].flatMap((group) =>
  readdirSync(path.join(REPO_ROOT, group), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${group}/${entry.name}`),
);

const rootPackage = readPackageJson('package.json');
const workspacePackages = WORKSPACE_DIRS.map((dir) => ({
  dir,
  pkg: readPackageJson(`${dir}/package.json`),
}));

describe('root package.json', () => {
  it.each([
    'dev',
    'dev:web',
    'dev:api',
    'build',
    'lint',
    'lint:fix',
    'prepare',
    'typecheck',
    'test',
    'test:watch',
    'test:e2e',
    'e2e:install-browsers',
    'format',
    'format:check',
    'check:boundaries',
    'clean',
    'db:up',
    'db:down',
    'db:logs',
    'db:migrate',
    'db:seed',
    'db:reset',
  ])('defines the %s script', (script) => {
    expect(rootPackage.scripts?.[script]).toBeTruthy();
  });

  it('does not define an "install" lifecycle script', () => {
    expect(rootPackage.scripts?.['install']).toBeUndefined();
  });

  it('runs the Husky installer through the CI-aware wrapper', () => {
    expect(rootPackage.scripts?.['prepare']).toBe('node .husky/install.mjs');
  });

  it('pins the package manager and the Node.js line', () => {
    expect(rootPackage.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
    const nodeVersion = readFileSync(path.join(REPO_ROOT, '.node-version'), 'utf8').trim();
    const major = nodeVersion.split('.')[0] ?? '';
    expect(nodeVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(rootPackage.engines?.['node']).toContain(`<${String(Number(major) + 1)}`);
  });
});

describe('workspace package manifests', () => {
  it('discovers all 12 workspace packages', () => {
    expect(workspacePackages.map(({ pkg }) => pkg.name).sort()).toEqual([
      '@caselens/agent',
      '@caselens/api',
      '@caselens/catalog',
      '@caselens/config',
      '@caselens/contracts',
      '@caselens/db',
      '@caselens/e2e',
      '@caselens/evals',
      '@caselens/fixtures',
      '@caselens/renderer',
      '@caselens/repo-tests',
      '@caselens/web',
    ]);
  });

  it('bounds the workers of every unit suite through a shared Vitest preset', () => {
    const unbounded = workspacePackages
      .filter(({ pkg }) => pkg.scripts?.test !== undefined)
      .filter(
        ({ dir }) =>
          !/\b(nodeTestConfig|jsdomTestConfig)\b/.test(
            readFileSync(path.join(REPO_ROOT, dir, 'vitest.config.ts'), 'utf8'),
          ),
      )
      .map(({ dir }) => dir);
    expect(unbounded).toEqual([]);
  });

  it('pins every dependency to an exact version or the workspace protocol', () => {
    const loose = [rootPackage, ...workspacePackages.map(({ pkg }) => pkg)].flatMap((pkg) =>
      [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies].flatMap((deps) =>
        Object.entries(deps ?? {})
          .filter(([, version]) => !/^(\d+\.\d+\.\d+|workspace:\*)$/.test(version))
          .map(([name, version]) => `${pkg.name}: ${name}@${version}`),
      ),
    );
    expect(loose).toEqual([]);
  });

  it('uses one version of each dependency across all manifests', () => {
    const versions = new Map<string, Set<string>>();
    for (const pkg of [rootPackage, ...workspacePackages.map(({ pkg }) => pkg)]) {
      for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
        for (const [name, version] of Object.entries(deps ?? {})) {
          versions.set(name, (versions.get(name) ?? new Set<string>()).add(version));
        }
      }
    }
    const drifting = [...versions]
      .filter(([, set]) => set.size > 1)
      .map(([name, set]) => `${name}: ${[...set].join(', ')}`);
    expect(drifting).toEqual([]);
  });

  it.each(workspacePackages.filter(({ pkg }) => pkg.name !== '@caselens/config'))(
    '$pkg.name defines typecheck, lint and clean scripts',
    ({ pkg }) => {
      expect(Object.keys(pkg.scripts ?? {})).toEqual(
        expect.arrayContaining(['typecheck', 'lint', 'clean']),
      );
    },
  );
});

describe('turborepo task graph', () => {
  let commands: Map<string, string>;

  beforeAll(async () => {
    const turbo = path.join(REPO_ROOT, 'node_modules', 'turbo', 'bin', 'turbo');
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        process.execPath,
        [
          turbo,
          'run',
          'build',
          'lint',
          'lint:root',
          'typecheck',
          'typecheck:root',
          'test',
          '--dry=json',
        ],
        { cwd: REPO_ROOT, maxBuffer: 32 * 1024 * 1024 },
        (error, out) => {
          if (error) {
            reject(new Error('turbo --dry=json failed', { cause: error }));
          } else {
            resolve(out);
          }
        },
      );
    });
    const plan = JSON.parse(stdout.slice(stdout.indexOf('{'))) as {
      tasks: { taskId: string; command: string }[];
    };
    commands = new Map(plan.tasks.map((task) => [task.taskId, task.command]));
  });

  it.each([
    ['@caselens/api#build', 'tsup'],
    ['@caselens/web#build', 'next build'],
    ['@caselens/web#typecheck', 'next typegen && tsc --noEmit'],
    ['@caselens/contracts#test', 'vitest run'],
    ['@caselens/repo-tests#test', 'vitest run'],
    ['@caselens/agent#lint', 'eslint .'],
    ['//#lint:root', rootPackage.scripts?.['lint:root']],
    ['//#typecheck:root', rootPackage.scripts?.['typecheck:root']],
  ])('plans %s as "%s"', (taskId, command) => {
    expect(commands.get(taskId)).toBe(command);
  });

  it('plans test and typecheck for every package that defines them', () => {
    for (const { pkg } of workspacePackages) {
      for (const task of ['test', 'typecheck'] as const) {
        const script = pkg.scripts?.[task];
        if (script !== undefined) {
          expect(commands.get(`${pkg.name}#${task}`)).toBe(script);
        }
      }
    }
  });
});
