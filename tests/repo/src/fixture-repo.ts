import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const CHECKER = path.join(REPO_ROOT, 'scripts', 'check-boundaries.mjs');

type Files = Readonly<Record<string, string>>;

function workspacePackage(name: string, dependencies: readonly string[]): string {
  return JSON.stringify({
    name,
    private: true,
    type: 'module',
    exports: { '.': './src/index.ts' },
    dependencies: Object.fromEntries(
      dependencies.map((dep) => [dep, dep.startsWith('@caselens/') ? 'workspace:*' : '1.0.0']),
    ),
  });
}

const WORKSPACE: Readonly<Record<string, { dir: string; deps: readonly string[] }>> = {
  '@caselens/contracts': { dir: 'packages/contracts', deps: ['zod', 'react'] },
  '@caselens/catalog': { dir: 'packages/catalog', deps: ['@caselens/contracts', 'react'] },
  '@caselens/renderer': {
    dir: 'packages/renderer',
    deps: ['@caselens/catalog', '@caselens/contracts', 'react'],
  },
  '@caselens/agent': { dir: 'packages/agent', deps: ['@caselens/contracts', 'ai'] },
  '@caselens/db': { dir: 'packages/db', deps: ['@caselens/contracts', 'drizzle-orm', 'pg'] },
  '@caselens/web': {
    dir: 'apps/web',
    deps: ['@caselens/catalog', '@caselens/contracts', 'axios'],
  },
  '@caselens/api': {
    dir: 'apps/api',
    deps: ['@caselens/agent', '@caselens/db', 'better-auth', 'fastify', 'react'],
  },
  '@caselens/e2e': { dir: 'tests/e2e', deps: [] },
};

const FAKE_NPM_MODULES = [
  'zod',
  'axios',
  'ai',
  'drizzle-orm',
  'pg',
  'better-auth',
  'fastify',
  'react',
];

export const CLEAN_FILES: Files = {
  'packages/contracts/src/index.ts':
    "import { z } from 'zod';\n\nexport const Marker = z.string();\n",
  'packages/contracts/src/internal.ts': 'export const INTERNAL = 1;\n',
  'packages/catalog/src/index.ts':
    "import { Marker } from '@caselens/contracts';\n\nexport const CatalogMarker = Marker;\n",
  'packages/renderer/src/index.ts':
    "import { createElement } from 'react';\nimport { CatalogMarker } from '@caselens/catalog';\n\nexport const view = [createElement, CatalogMarker];\n",
  'packages/agent/src/index.ts':
    "import { generateText } from 'ai';\nimport { Marker } from '@caselens/contracts';\n\nexport const run = [generateText, Marker];\n",
  'packages/db/src/index.ts':
    "import { sql } from 'drizzle-orm';\nimport pg from 'pg';\n\nexport const query = [sql, pg];\n",
  'apps/api/src/platform/auth/index.ts':
    "import { betterAuth } from 'better-auth';\n\nexport const auth = betterAuth;\n",
  'apps/web/src/page.tsx':
    "import type { CatalogMarker } from '@caselens/catalog';\nimport { Marker } from '@caselens/contracts';\n\nexport type Shape = typeof CatalogMarker;\nexport const page = Marker;\n",
  'apps/web/src/app/layout.tsx':
    "import { Providers } from '../shared/lib/providers';\n\nexport const layout = Providers;\n",
  'apps/web/src/shared/lib/providers.tsx':
    "import { ApiContractError } from '../api-client/contract-error';\n\nexport const Providers = ApiContractError;\n",
  'apps/web/src/shared/api-client/contract-error.ts':
    'export class ApiContractError extends Error {}\n',
  'apps/web/src/shared/api-client/index.ts':
    "import axios from 'axios';\nimport { Marker } from '@caselens/contracts';\n\nexport { ApiContractError } from './contract-error';\nexport const client = [axios, Marker];\n",
  'apps/api/src/platform/config/index.ts': 'export const port = process.env.API_PORT;\n',
  'apps/api/src/features/runs/index.ts':
    "import { repository } from './repository';\n\nexport const runs = repository;\n",
  'apps/api/src/features/runs/repository.ts': 'export const repository = {};\n',
  'apps/api/src/features/cases/index.ts':
    "import { runs } from '../runs/index';\nimport { query } from '@caselens/db';\nimport fastify from 'fastify';\n\nexport const cases = [runs, query, fastify];\n",
  'tests/e2e/smoke.ts': "export const url = 'http://127.0.0.1:3000';\n",
};

export const VIOLATIONS = [
  {
    rule: 'ai-sdk-only-in-agent',
    file: 'packages/catalog/src/uses-ai.ts',
    source: "import { generateText } from 'ai';\n\nexport const x = generateText;\n",
  },
  {
    rule: 'drizzle-only-in-db',
    file: 'apps/api/src/features/cases/uses-drizzle.ts',
    source: "import { sql } from 'drizzle-orm';\n\nexport const x = sql;\n",
  },
  {
    rule: 'drizzle-only-in-db',
    file: 'apps/api/src/features/cases/uses-pg.ts',
    source: "import pg from 'pg';\n\nexport const x = pg;\n",
  },
  {
    rule: 'better-auth-only-in-platform-auth',
    file: 'apps/api/src/features/cases/uses-better-auth.ts',
    source: "import { betterAuth } from 'better-auth';\n\nexport const x = betterAuth;\n",
  },
  {
    rule: 'better-auth-only-in-platform-auth',
    file: 'packages/db/src/uses-better-auth.ts',
    source: "import { betterAuth } from 'better-auth';\n\nexport const x = betterAuth;\n",
  },
  {
    rule: 'env-access',
    file: 'packages/contracts/src/reads-env.ts',
    source: 'export const secret = process.env.SECRET;\n',
  },
  {
    rule: 'env-access',
    file: 'apps/web/src/reads-meta-env.ts',
    source: 'export const mode = import.meta.env.MODE;\n',
  },
  {
    rule: 'env-access',
    file: 'packages/db/src/destructures-env.ts',
    source: 'const { env } = process;\n\nexport const url = env.DATABASE_URL;\n',
  },
  {
    rule: 'env-access',
    file: 'packages/agent/src/imports-env.ts',
    source: "import { env } from 'node:process';\n\nexport const key = env.KEY;\n",
  },
  {
    rule: 'workspace-graph:apps/web',
    file: 'apps/web/src/uses-db.ts',
    source: "import { query } from '@caselens/db';\n\nexport const x = query;\n",
  },
  {
    rule: 'agent-no-db-or-http-framework',
    file: 'packages/agent/src/uses-fastify.ts',
    source: "import fastify from 'fastify';\n\nexport const x = fastify;\n",
  },
  {
    rule: 'api-feature-isolation',
    file: 'apps/api/src/features/cases/reaches-into-runs.ts',
    source: "import { repository } from '../runs/repository';\n\nexport const x = repository;\n",
  },
  {
    rule: 'public-entry-only',
    file: 'packages/catalog/src/relative-deep-import.ts',
    source:
      "import { INTERNAL } from '../../contracts/src/internal';\n\nexport const x = INTERNAL;\n",
  },
  {
    rule: 'no-relative-cross-package',
    file: 'packages/catalog/src/relative-deep-import.ts',
    source: null,
  },
  {
    rule: 'no-unresolvable',
    file: 'packages/catalog/src/named-deep-import.ts',
    source:
      "import { INTERNAL } from '@caselens/contracts/src/internal';\n\nexport const x = INTERNAL;\n",
  },
  {
    rule: 'no-circular',
    file: 'packages/catalog/src/cycle-a.ts',
    source: "import { b } from './cycle-b';\n\nexport const a = (): unknown => b;\n",
  },
  {
    rule: 'workspace-graph:packages/contracts',
    file: 'packages/contracts/src/uses-catalog.ts',
    source:
      "import { CatalogMarker } from '@caselens/catalog';\n\nexport const x = CatalogMarker;\n",
  },
  {
    rule: 'contracts-only-zod',
    file: 'packages/contracts/src/uses-catalog.ts',
    source: null,
  },
  {
    rule: 'contracts-only-zod',
    file: 'packages/contracts/src/uses-react.ts',
    source: "import { createElement } from 'react';\n\nexport const x = createElement;\n",
  },
  {
    rule: 'catalog-no-react',
    file: 'packages/catalog/src/uses-react.ts',
    source: "import { createElement } from 'react';\n\nexport const x = createElement;\n",
  },
  {
    rule: 'workspace-graph:packages/renderer',
    file: 'packages/renderer/src/uses-db.ts',
    source: "import { query } from '@caselens/db';\n\nexport const x = query;\n",
  },
  {
    rule: 'workspace-graph:packages/renderer',
    file: 'packages/renderer/src/uses-agent.ts',
    source: "import { run } from '@caselens/agent';\n\nexport const x = run;\n",
  },
  {
    rule: 'workspace-graph:packages/renderer',
    file: 'packages/renderer/src/uses-web.ts',
    source: "import { page } from '../../../apps/web/src/page';\n\nexport const x = page;\n",
  },
  {
    rule: 'renderer-browser-only',
    file: 'packages/renderer/src/uses-fastify.ts',
    source: "import fastify from 'fastify';\n\nexport const x = fastify;\n",
  },
  {
    rule: 'api-no-ui-frameworks',
    file: 'apps/api/src/platform/uses-react.ts',
    source: "import { createElement } from 'react';\n\nexport const x = createElement;\n",
  },
  {
    rule: 'web-catalog-type-only',
    file: 'apps/web/src/value-imports-catalog.ts',
    source:
      "import { CatalogMarker } from '@caselens/catalog';\n\nexport const x = CatalogMarker;\n",
  },
  {
    rule: 'tests-no-source-imports',
    file: 'tests/e2e/imports-source.ts',
    source:
      "import { runs } from '../../apps/api/src/features/runs/index';\n\nexport const x = runs;\n",
  },
  {
    rule: 'no-undeclared-dependency',
    file: 'packages/catalog/src/uses-ai.ts',
    source: null,
  },
  {
    rule: 'web-layout-no-api-client',
    file: 'apps/web/src/app/layout.tsx',
    source: null,
  },
] as const satisfies readonly { rule: string; file: string; source: string | null }[];

const VIOLATION_SUPPORT_FILES: Files = {
  'apps/web/src/shared/lib/providers.tsx':
    "import { ApiContractError } from '../api-client';\n\nexport const Providers = ApiContractError;\n",
  'packages/catalog/src/cycle-b.ts':
    "import { a } from './cycle-a';\n\nexport const b = (): unknown => a;\n",
};

export function violationFiles(): Files {
  return {
    ...VIOLATION_SUPPORT_FILES,
    ...Object.fromEntries(
      VIOLATIONS.flatMap((violation) =>
        violation.source === null ? [] : [[violation.file, violation.source]],
      ),
    ),
  };
}

export interface FixtureRepo {
  readonly root: string;
  write(files: Files): void;
  dispose(): void;
}

export function createFixtureRepo(): FixtureRepo {
  const root = mkdtempSync(path.join(tmpdir(), 'caselens-boundaries-'));

  const write = (files: Files) => {
    for (const [relative, content] of Object.entries(files)) {
      const target = path.join(root, relative);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  };

  for (const [name, { dir, deps }] of Object.entries(WORKSPACE)) {
    write({ [`${dir}/package.json`]: workspacePackage(name, deps) });
    const link = path.join(root, 'node_modules', name);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(path.join(root, dir), link, 'junction');
  }
  for (const name of FAKE_NPM_MODULES) {
    write({
      [`node_modules/${name}/package.json`]: JSON.stringify({
        name,
        version: '1.0.0',
        main: 'dist/index.js',
      }),
      [`node_modules/${name}/dist/index.js`]: 'module.exports = {};\n',
    });
  }
  write({ 'package.json': JSON.stringify({ name: 'fixture', private: true }) });
  write(CLEAN_FILES);

  return {
    root,
    write,
    dispose: () => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export interface CheckResult {
  readonly exitCode: number;
  readonly output: string;
}

export function runChecker(root?: string): Promise<CheckResult> {
  const args = root === undefined ? [CHECKER] : [CHECKER, '--root', root];
  return new Promise((resolve) => {
    execFile(process.execPath, args, { cwd: REPO_ROOT }, (error, stdout, stderr) => {
      const exitCode = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
      resolve({ exitCode, output: `${stdout}${stderr}` });
    });
  });
}
