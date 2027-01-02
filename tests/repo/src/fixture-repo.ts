import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const CHECKER = path.join(REPO_ROOT, 'scripts', 'check-boundaries.mjs');

/**
 * The web folders with the chain API -> mapper -> repository -> hook -> component, each with the
 * contract types that only its data layer may know. dependency-cruiser and ESLint read the same file.
 */
export const WEB_LAYERED_SLICES = JSON.parse(
  readFileSync(path.join(REPO_ROOT, 'packages/config/eslint/web-layered-slices.json'), 'utf8'),
) as Readonly<Record<string, readonly string[]>>;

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
  '@caselens/agent': {
    dir: 'packages/agent',
    deps: ['@caselens/contracts', 'ai', '@ai-sdk/anthropic'],
  },
  '@caselens/db': { dir: 'packages/db', deps: ['@caselens/contracts', 'drizzle-orm', 'pg'] },
  '@caselens/web': {
    dir: 'apps/web',
    deps: [
      '@caselens/catalog',
      '@caselens/contracts',
      '@caselens/renderer',
      '@storybook/nextjs-vite',
      '@tanstack/react-query',
      'axios',
      'next',
      'radix-ui',
      'react',
      'react-dom',
      'react-hook-form',
      'zod',
    ],
  },
  '@caselens/api': {
    dir: 'apps/api',
    deps: ['@caselens/agent', '@caselens/db', 'better-auth', 'fastify', 'react'],
  },
  '@caselens/e2e': { dir: 'tests/e2e', deps: [] },
};

/** Mirrors apps/web/tsconfig.json: `paths` without `baseUrl` (deprecated in TypeScript 6). */
export const WEB_TSCONFIG = JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } });

const FAKE_NPM_MODULES = [
  '@ai-sdk/anthropic',
  '@storybook/nextjs-vite',
  '@tanstack/react-query',
  'zod',
  'axios',
  'ai',
  'drizzle-orm',
  'pg',
  'better-auth',
  'fastify',
  'next',
  'radix-ui',
  'react',
  'react-dom',
  'react-hook-form',
];

/** The import specifier of a file or fake package of the fixture. */
function specifierOf(target: string): string {
  const npmPackage = /^node_modules\/(.+)\/dist\/index\.js$/.exec(target)?.[1];
  if (npmPackage !== undefined) return npmPackage;
  const workspace = /^packages\/([^/]+)\/src\/index\.ts$/.exec(target)?.[1];
  if (workspace !== undefined) return `@caselens/${workspace}`;
  return target.replace('apps/web/src/', '@/').replace(/(?:\/index)?\.tsx?$/, '');
}

/** The source of a web file that imports every target. */
function importing(values: readonly string[], types: readonly string[] = []): string {
  return [
    ...types.map((target, i) => `import type * as t${String(i)} from '${specifierOf(target)}';`),
    ...values.map((target, i) => `import * as v${String(i)} from '${specifierOf(target)}';`),
    `export type T = [${types.map((_, i) => `typeof t${String(i)}`).join(', ')}];`,
    `export const x = [${values.map((_, i) => `v${String(i)}`).join(', ')}];`,
    '',
  ].join('\n');
}

const FAKE_WEB = 'apps/web/src';
const FAKE_WORKSPACE = `${FAKE_WEB}/features/workspace`;
const FAKE_SESSION = `${FAKE_WEB}/entities/session`;
const FAKE_AUTH = `${FAKE_WEB}/features/auth`;

const fakePackage = (name: string) => `node_modules/${name}/dist/index.js`;

const UI_PACKAGES = ['react', 'react-dom', 'next', 'radix-ui'].map(fakePackage);
const QUERY_LIBRARY = fakePackage('@tanstack/react-query');
const DATA_PACKAGES = [QUERY_LIBRARY, fakePackage('axios')];
const CONTRACTS = 'packages/contracts/src/index.ts';
const RENDERER = 'packages/renderer/src/index.ts';
const SHARED_UI = `${FAKE_WEB}/shared/ui/button.tsx`;
const SHARED_CLIENT = `${FAKE_WEB}/shared/api/index.ts`;
const SHARED_API_ERROR = `${FAKE_WEB}/shared/api/api-error.ts`;
const SHARED_ERROR_CHECKS = `${FAKE_WEB}/shared/api/error-checks.ts`;
const SHARED_SSE = `${FAKE_WEB}/shared/sse/open-event-source.ts`;
const SHARED_HOOK = `${FAKE_WEB}/shared/hooks/width-context.ts`;
const SCHEMA_RESOLVER = `${FAKE_WEB}/shared/utils/schema-resolver.ts`;
const ZOD = fakePackage('zod');
const FORM_LIBRARY = fakePackage('react-hook-form');
const STORYBOOK = fakePackage('@storybook/nextjs-vite');
const FEATURE_SCHEMA = `${FAKE_WORKSPACE}/schemas/range.ts`;
const ENTITY_SCHEMA = `${FAKE_SESSION}/schemas/stored.ts`;
const SERVICE = `${FAKE_WORKSPACE}/services/command-service.ts`;
const SERVICE_FACTORY = `${FAKE_WORKSPACE}/services/create-command-service.ts`;

/** The files of a layered folder in the fixture. */
const LAYERED = Object.entries(WEB_LAYERED_SLICES).map(([slice, serverShapes]) => {
  const root = `${FAKE_WEB}/${slice}`;
  return {
    root,
    serverShapes,
    api: `${root}/api/layered-api.ts`,
    mapper: `${root}/mappers/layered-mapper.ts`,
    repository: `${root}/repositories/layered-repository.ts`,
    hook: `${root}/hooks/use-layered-query.ts`,
    component: `${root}/ui/layered-screen.tsx`,
    planted: (...folders: readonly string[]) =>
      folders.map((folder) => `${root}/${folder}/planted.${folder === 'ui' ? 'tsx' : 'ts'}`),
  };
});

const CLEAN_LAYERED_FILES: Files = Object.fromEntries(
  LAYERED.flatMap(({ root, api, mapper, repository, hook, component }) => [
    [`${root}/models/layered-model.ts`, importing([], [CONTRACTS])],
    [`${root}/utils/layered-rule.ts`, importing([], [`${root}/models/layered-model.ts`])],
    [api, importing([CONTRACTS, SHARED_CLIENT])],
    [
      mapper,
      importing(
        [CONTRACTS, SHARED_CLIENT, `${root}/utils/layered-rule.ts`],
        [`${root}/models/layered-model.ts`],
      ),
    ],
    [repository, importing([api, mapper])],
    [
      `${root}/repositories/layered-repository.test.ts`,
      importing([api, mapper, repository, `${root}/testing/layered-builder.ts`]),
    ],
    [hook, importing([fakePackage('react'), fakePackage('@tanstack/react-query'), repository])],
    [
      `${root}/hooks/use-layered-query.test.tsx`,
      importing([fakePackage('@tanstack/react-query'), mapper, repository, hook]),
    ],
    [component, importing([fakePackage('react'), SHARED_UI, hook])],
    [`${root}/testing/layered-builder.ts`, importing([CONTRACTS, mapper])],
  ]),
);

/**
 * What the responsibility folders of ADR 0016 may import. Each exemption of a rule has a file here:
 * a wrong name in an exemption makes the clean fixture fail.
 */
const CLEAN_WEB_FOLDERS: Files = {
  [SHARED_SSE]: importing([SHARED_CLIENT], [RENDERER]),
  [SHARED_HOOK]: importing([fakePackage('react')]),
  [`${FAKE_WEB}/shared/models/tone.ts`]: importing([], [CONTRACTS]),
  [`${FAKE_WEB}/shared/constants/words.ts`]: importing([], [CONTRACTS]),
  [`${FAKE_WEB}/shared/utils/money.ts`]: importing([CONTRACTS]),
  [SCHEMA_RESOLVER]: importing([], [FORM_LIBRARY]),
  [`${FAKE_WEB}/shared/utils/schema-resolver.test.ts`]: importing([SCHEMA_RESOLVER, FORM_LIBRARY]),
  [`${FAKE_WEB}/shared/utils/money.test.ts`]: importing([
    fakePackage('react'),
    SHARED_UI,
    SHARED_CLIENT,
  ]),

  [`${FAKE_WORKSPACE}/models/connection.ts`]: importing([], [CONTRACTS]),
  [`${FAKE_WORKSPACE}/models/status.ts`]: importing([], [`${FAKE_WORKSPACE}/models/connection.ts`]),
  [`${FAKE_WORKSPACE}/models/status.test.ts`]: importing([
    CONTRACTS,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
    `${FAKE_SESSION}/index.ts`,
  ]),
  [`${FAKE_WORKSPACE}/constants/labels.ts`]: importing([], [CONTRACTS]),
  [`${FAKE_WORKSPACE}/constants/words.ts`]: importing(
    [`${FAKE_WORKSPACE}/constants/labels.ts`],
    [CONTRACTS, `${FAKE_WORKSPACE}/models/status.ts`],
  ),
  [`${FAKE_WORKSPACE}/constants/words.test.ts`]: importing([
    CONTRACTS,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
    `${FAKE_SESSION}/index.ts`,
  ]),
  [`${FAKE_WORKSPACE}/utils/day.ts`]: importing([]),
  [`${FAKE_WORKSPACE}/schemas/day.ts`]: importing([ZOD]),
  [FEATURE_SCHEMA]: importing(
    [
      ZOD,
      CONTRACTS,
      `${FAKE_WORKSPACE}/schemas/day.ts`,
      `${FAKE_WORKSPACE}/utils/day.ts`,
      `${FAKE_WORKSPACE}/constants/words.ts`,
    ],
    [`${FAKE_WORKSPACE}/models/status.ts`],
  ),
  [`${FAKE_WORKSPACE}/schemas/range.test.ts`]: importing([FEATURE_SCHEMA, SHARED_UI]),
  [ENTITY_SCHEMA]: importing([ZOD]),
  [`${FAKE_WORKSPACE}/utils/explain.ts`]: importing(
    [
      CONTRACTS,
      `${FAKE_SESSION}/rules.ts`,
      `${FAKE_WORKSPACE}/constants/words.ts`,
      `${FAKE_WEB}/shared/constants/words.ts`,
      `${FAKE_WEB}/shared/utils/money.ts`,
      SHARED_ERROR_CHECKS,
    ],
    [`${FAKE_WORKSPACE}/models/status.ts`, `${FAKE_WEB}/shared/models/tone.ts`, FEATURE_SCHEMA],
  ),
  [`${FAKE_WORKSPACE}/utils/explain.test.ts`]: importing([
    fakePackage('react'),
    SHARED_UI,
    `${FAKE_SESSION}/index.ts`,
    `${FAKE_WORKSPACE}/api/session-reads.ts`,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
  ]),
  [`${FAKE_WEB}/features/audit/utils/surface-at.ts`]: importing([RENDERER], [CONTRACTS]),

  [`${FAKE_WORKSPACE}/api/session-reads.ts`]: importing(
    [
      QUERY_LIBRARY,
      SHARED_CLIENT,
      SHARED_SSE,
      `${FAKE_SESSION}/index.ts`,
      `${FAKE_WORKSPACE}/utils/explain.ts`,
    ],
    [RENDERER],
  ),
  [`${FAKE_WORKSPACE}/api/runs.ts`]: importing([SHARED_CLIENT], [FEATURE_SCHEMA]),
  [`${FAKE_WORKSPACE}/api/runs.test.ts`]: importing([
    fakePackage('react'),
    RENDERER,
    `${FAKE_WORKSPACE}/hooks/pane-context.ts`,
  ]),
  // The violations replace these files by ones that import values.
  [`${FAKE_WORKSPACE}/api/send-command.ts`]: importing(
    [`${FAKE_SESSION}/rules.ts`, `${FAKE_WORKSPACE}/utils/explain.ts`],
    [
      QUERY_LIBRARY,
      SHARED_CLIENT,
      `${FAKE_SESSION}/index.ts`,
      `${FAKE_WORKSPACE}/api/session-reads.ts`,
    ],
  ),
  [`${FAKE_WORKSPACE}/api/session-stream.ts`]: importing(
    [`${FAKE_WORKSPACE}/utils/explain.ts`],
    [RENDERER, SHARED_SSE, `${FAKE_WORKSPACE}/api/session-reads.ts`],
  ),
  [`${FAKE_WORKSPACE}/api/run-events.ts`]: importing([], [CONTRACTS, RENDERER, SHARED_SSE]),
  [`${FAKE_WORKSPACE}/api/surface-origin.ts`]: importing([], [RENDERER, `${FAKE_AUTH}/index.ts`]),
  [`${FAKE_WORKSPACE}/api/send-command.test.ts`]: importing([
    SHARED_CLIENT,
    `${FAKE_WORKSPACE}/api/session-reads.ts`,
  ]),

  [SERVICE]: importing(
    [
      CONTRACTS,
      `${FAKE_SESSION}/rules.ts`,
      `${FAKE_WORKSPACE}/api/send-command.ts`,
      `${FAKE_WORKSPACE}/utils/explain.ts`,
    ],
    [QUERY_LIBRARY, SHARED_CLIENT, RENDERER, `${FAKE_WORKSPACE}/api/runs.ts`],
  ),
  [SERVICE_FACTORY]: importing(
    [
      SERVICE,
      `${FAKE_SESSION}/index.ts`,
      `${FAKE_WORKSPACE}/api/runs.ts`,
      `${FAKE_WORKSPACE}/api/session-reads.ts`,
    ],
    [fakePackage('@tanstack/react-query'), RENDERER],
  ),
  [`${FAKE_WORKSPACE}/services/command-service.test.ts`]: importing([
    QUERY_LIBRARY,
    fakePackage('react'),
    SERVICE,
    SHARED_UI,
    SHARED_CLIENT,
    `${FAKE_SESSION}/index.ts`,
    `${FAKE_WORKSPACE}/api/runs.ts`,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
  ]),

  [`${FAKE_WORKSPACE}/hooks/pane-context.ts`]: importing([
    fakePackage('react'),
    fakePackage('@tanstack/react-query'),
    FORM_LIBRARY,
    RENDERER,
    FEATURE_SCHEMA,
    SHARED_HOOK,
    SHARED_SSE,
    `${FAKE_WORKSPACE}/api/session-reads.ts`,
    `${FAKE_WORKSPACE}/api/session-stream.ts`,
    SERVICE_FACTORY,
  ]),
  [`${FAKE_WORKSPACE}/hooks/pane-context.test.tsx`]: importing([
    SHARED_UI,
    `${FAKE_WORKSPACE}/ui/status.tsx`,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
  ]),
  [`${FAKE_WORKSPACE}/ui/status.tsx`]: importing([
    ...UI_PACKAGES,
    FORM_LIBRARY,
    RENDERER,
    FEATURE_SCHEMA,
    SCHEMA_RESOLVER,
    SHARED_UI,
    SHARED_CLIENT,
    `${FAKE_WORKSPACE}/api/session-reads.ts`,
    `${FAKE_WORKSPACE}/hooks/pane-context.ts`,
  ]),
  [`${FAKE_WORKSPACE}/ui/status.test.tsx`]: importing([
    SHARED_SSE,
    `${FAKE_WORKSPACE}/api/runs.ts`,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
  ]),
  [`${FAKE_WORKSPACE}/ui/status.stories.tsx`]: importing([
    STORYBOOK,
    SHARED_SSE,
    `${FAKE_SESSION}/index.ts`,
    `${FAKE_WORKSPACE}/api/runs.ts`,
    `${FAKE_WORKSPACE}/ui/status.tsx`,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
  ]),
  [`${FAKE_WEB}/shared/ui/button.stories.tsx`]: importing([STORYBOOK, SHARED_UI]).concat(
    'export const story = x;\n',
  ),
  'apps/web/.storybook/catalog-view.tsx': importing([RENDERER]).concat('export const view = x;\n'),
  'apps/web/.storybook/stories/text.stories.tsx':
    "import { view } from '../catalog-view';\n\nexport const Text = view;\n",
  [`${FAKE_WORKSPACE}/testing/fake-source.ts`]: importing([SHARED_SSE]),
  [`${FAKE_WORKSPACE}/testing/fake-screen.tsx`]: importing([
    `${FAKE_WORKSPACE}/ui/status.tsx`,
    `${FAKE_WORKSPACE}/testing/fake-source.ts`,
  ]),

  ...CLEAN_LAYERED_FILES,
  [`${FAKE_WEB}/features/audit/api/audit.ts`]: importing([SHARED_CLIENT]),
  [`${FAKE_WEB}/features/audit/ui/log.tsx`]: importing([`${FAKE_WEB}/features/audit/api/audit.ts`]),
  [`${FAKE_WEB}/features/settings/api/members.ts`]: importing([SHARED_CLIENT]),
  [`${FAKE_WEB}/features/settings/ui/members.tsx`]: importing([
    `${FAKE_WEB}/features/settings/api/members.ts`,
  ]),
  [`${FAKE_WEB}/features/usage/api/usage.ts`]: importing([SHARED_CLIENT]),
  [`${FAKE_WEB}/features/usage/ui/report.tsx`]: importing([
    `${FAKE_WEB}/features/usage/api/usage.ts`,
  ]),
  [`${FAKE_AUTH}/index.ts`]: importing([`${FAKE_AUTH}/ui/sign-in-form.tsx`]),
  [`${FAKE_AUTH}/api/sign-in-problem.ts`]: importing([SHARED_CLIENT]),
  [`${FAKE_AUTH}/ui/sign-in-form.tsx`]: importing([`${FAKE_AUTH}/api/sign-in-problem.ts`]),
  [`${FAKE_AUTH}/api/auth.ts`]: importing([SHARED_CLIENT]),
  [`${FAKE_AUTH}/api/session-channel.ts`]: importing([]),
  [`${FAKE_AUTH}/api/session-end.ts`]: importing([], [QUERY_LIBRARY]),
  [`${FAKE_AUTH}/ui/session-boundary.tsx`]: importing([
    `${FAKE_AUTH}/hooks/use-session-lifetime.ts`,
  ]),
  [`${FAKE_AUTH}/hooks/use-session-lifetime.ts`]: importing([
    SHARED_SSE,
    `${FAKE_AUTH}/api/auth.ts`,
    `${FAKE_AUTH}/api/session-channel.ts`,
    `${FAKE_AUTH}/api/session-end.ts`,
  ]),

  [`${FAKE_SESSION}/models/author.ts`]: importing([], [CONTRACTS]),
  [`${FAKE_SESSION}/models/message.ts`]: importing([], [`${FAKE_SESSION}/models/author.ts`]),
  [`${FAKE_SESSION}/constants/captions.ts`]: importing([], [`${FAKE_SESSION}/models/author.ts`]),
  [`${FAKE_SESSION}/hooks/session-context.ts`]: importing([`${FAKE_SESSION}/api/session.ts`]),
  [`${FAKE_SESSION}/testing/fake-session.ts`]: importing([], [CONTRACTS]),
};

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
  'apps/web/tsconfig.json': WEB_TSCONFIG,
  'apps/web/src/app/layout.tsx':
    "import { Providers } from '@/app/providers';\n\nexport const layout = Providers;\n",
  'apps/web/src/app/(app)/cases/page.tsx':
    "import { CaseList } from '@/features/cases';\n\nexport const page = CaseList;\n",
  'apps/web/src/app/providers.tsx':
    "import { isContractBroken } from '@/shared/api/error-checks';\n\nexport const Providers = isContractBroken;\n",
  'apps/web/src/shared/ui/button.tsx': 'export const Button = 1;\n',
  'apps/web/src/features/cases/index.ts':
    "import { casesQuery } from './api/cases';\n\nexport const CaseList = casesQuery;\n",
  'apps/web/src/features/cases/api/cases.ts':
    "import { client } from '@/shared/api';\n\nexport const casesQuery = client;\n",
  'apps/web/src/features/approvals/index.ts':
    "import { Button } from '@/shared/ui/button';\n\nexport const approvals = Button;\n",
  'apps/web/src/features/navigation/index.ts':
    "import { approvals } from '@/features/approvals';\n\nexport const navigation = approvals;\n",
  'apps/web/src/entities/session/utils/offer.ts':
    "import { Marker } from '@caselens/contracts';\n\nexport const sameOffer = Marker;\n",
  'apps/web/src/entities/session/rules.ts': "export { sameOffer } from './utils/offer';\n",
  'apps/web/src/entities/session/api/session.ts':
    "import { queryOptions } from '@tanstack/react-query';\n\nimport { client } from '@/shared/api';\n\nexport const sessionQuery = [queryOptions, client];\n",
  'apps/web/src/entities/session/ui/rejected-proposal.tsx':
    "import { createElement } from 'react';\n\nimport { sameOffer } from '../utils/offer';\n\nexport const RejectedProposal = [createElement, sameOffer];\n",
  'apps/web/src/entities/session/index.ts':
    "export { RejectedProposal } from './ui/rejected-proposal';\nexport { sessionQuery } from './api/session';\n",
  [SHARED_ERROR_CHECKS]: 'export const isContractBroken = 1;\n',
  [SHARED_API_ERROR]: 'export class ApiContractError extends Error {}\n',
  [SHARED_CLIENT]:
    "import axios from 'axios';\nimport { Marker } from '@caselens/contracts';\n\nexport { ApiContractError } from './api-error';\nexport { isContractBroken } from './error-checks';\nexport const client = [axios, Marker];\n",
  'apps/api/src/platform/config/index.ts': 'export const port = process.env.API_PORT;\n',
  'apps/api/src/features/runs/index.ts':
    "import { repository } from './repository';\n\nexport const runs = repository;\n",
  'apps/api/src/features/runs/repository.ts': 'export const repository = {};\n',
  'apps/api/src/features/cases/index.ts':
    "import type { runs } from '../runs/index';\nimport { query } from '@caselens/db';\nimport fastify from 'fastify';\n\nexport type Runs = typeof runs;\nexport const cases = [query, fastify];\n",
  // dependency-cruiser counts the inline form as type-only; lint is what rejects it.
  'apps/api/src/features/audit/index.ts':
    "import { type runs } from '../runs/index';\n\nexport type Runs = typeof runs;\n",
  'apps/api/src/features/cases/routes.ts':
    "import { auth } from '../../platform/auth/index';\n\nexport const routes = auth;\n",
  'apps/api/src/features/cases/member-routes.ts':
    "import { auth } from '../../platform/auth/index';\n\nexport const memberRoutes = auth;\n",
  'apps/api/src/features/cases/service.ts':
    "import type { auth } from '../../platform/auth/index';\n\nexport type Auth = typeof auth;\n",
  'apps/api/src/features/audit/wiring.test.ts':
    "import { runs } from '../runs/index';\n\nexport const x = runs;\n",
  'apps/api/src/platform/wiring.test.ts':
    "import { runs } from '../features/runs/index';\n\nexport const x = runs;\n",
  'tests/e2e/smoke.ts': "export const url = 'http://127.0.0.1:3000';\n",
  ...CLEAN_WEB_FOLDERS,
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
    rule: 'ai-sdk-only-in-agent',
    file: 'apps/api/src/features/cases/uses-provider.ts',
    source: "import { anthropic } from '@ai-sdk/anthropic';\n\nexport const x = anthropic;\n",
  },
  {
    rule: 'ai-sdk-only-in-agent',
    file: 'packages/db/src/uses-provider.ts',
    source: "import { anthropic } from '@ai-sdk/anthropic';\n\nexport const x = anthropic;\n",
  },
  {
    rule: 'agent-no-db-or-http-framework',
    file: 'packages/agent/src/uses-db.ts',
    source: "import { query } from '@caselens/db';\n\nexport const x = query;\n",
  },
  {
    rule: 'workspace-graph:packages/agent',
    file: 'packages/agent/src/uses-db.ts',
    source: null,
  },
  {
    rule: 'agent-no-db-or-http-framework',
    file: 'packages/agent/src/uses-pg.ts',
    source: "import pg from 'pg';\n\nexport const x = pg;\n",
  },
  {
    rule: 'agent-no-db-or-http-framework',
    file: 'packages/agent/src/uses-drizzle.ts',
    source: "import { sql } from 'drizzle-orm';\n\nexport const x = sql;\n",
  },
  {
    rule: 'drizzle-only-in-db',
    file: 'packages/agent/src/uses-drizzle.ts',
    source: null,
  },
  {
    rule: 'env-access',
    file: 'packages/agent/src/reads-process-env.ts',
    source: 'export const key = process.env.AGENT_API_KEY;\n',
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
    rule: 'api-feature-type-only',
    file: 'apps/api/src/features/events/imports-value.ts',
    source: "import { runs } from '../runs/index';\n\nexport const x = runs;\n",
  },
  {
    rule: 'api-feature-type-only',
    file: 'apps/api/src/features/events/mixes-inline-type.ts',
    source:
      "import { type Runs, cases } from '../cases/index';\n\nexport const x: Runs[] = [];\nexport const y = cases;\n",
  },
  {
    rule: 'api-feature-type-only',
    file: 'apps/api/src/features/events/imports-type-and-value.ts',
    source:
      "import type { Runs } from '../cases/index';\nimport { cases } from '../cases/index';\n\nexport const x: Runs[] = [];\nexport const y = cases;\n",
  },
  {
    rule: 'api-feature-type-only',
    file: 'apps/api/src/features/events/re-exports-value.ts',
    source: "export { runs } from '../runs/index';\n",
  },
  {
    rule: 'api-feature-no-auth-runtime',
    file: 'apps/api/src/features/cases/loads-auth.ts',
    source: "import { auth } from '../../platform/auth/index';\n\nexport const x = auth;\n",
  },
  {
    rule: 'api-feature-no-auth-runtime',
    file: 'apps/api/src/features/cases/mixes-auth-type.ts',
    source:
      "import { type auth as Auth, auth } from '../../platform/auth/index';\n\nexport const x: typeof Auth = auth;\n",
  },
  {
    rule: 'api-feature-no-auth-runtime',
    file: 'apps/api/src/features/cases/re-exports-auth.ts',
    source: "export { auth } from '../../platform/auth/index';\n",
  },
  {
    rule: 'api-feature-no-auth-runtime',
    file: 'apps/api/src/features/cases/myroutes.ts',
    source: "import { auth } from '../../platform/auth/index';\n\nexport const x = auth;\n",
  },
  {
    rule: 'api-feature-no-auth-runtime',
    file: 'apps/api/src/features/cases/routes-helper.ts',
    source: "import { auth } from '../../platform/auth/index';\n\nexport const x = auth;\n",
  },
  {
    rule: 'api-platform-no-features',
    file: 'apps/api/src/platform/wires-feature.ts',
    source: "import { runs } from '../features/runs/index';\n\nexport const x = runs;\n",
  },
  {
    rule: 'api-platform-no-features',
    file: 'apps/api/src/platform/types-feature.ts',
    source:
      "import { type runs } from '../features/runs/index';\n\nexport type Runs = typeof runs;\n",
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
    rule: 'web-layout-no-axios-or-zod',
    file: 'apps/web/src/app/layout.tsx',
    source: null,
  },
  {
    rule: 'workspace-graph:packages/catalog',
    file: 'packages/catalog/src/uses-web-ui.ts',
    source:
      "import { Button } from '../../../apps/web/src/shared/ui/button';\n\nexport const x = Button;\n",
  },
  {
    // The `@/*` alias is resolved for every cruised file, so a package that borrows it
    // still lands in apps/web and is caught by the workspace graph.
    rule: 'workspace-graph:packages/catalog',
    file: 'packages/catalog/src/aliases-web-ui.ts',
    source: "import { Button } from '@/shared/ui/button';\n\nexport const x = Button;\n",
  },
  {
    rule: 'web-feature-isolation',
    file: 'apps/web/src/features/approvals/ui/reaches-into-cases.tsx',
    source:
      "import { casesQuery } from '@/features/cases/api/cases';\n\nexport const x = casesQuery;\n",
  },
  {
    rule: 'web-feature-public-entry',
    file: 'apps/web/src/app/(app)/cases/reaches-into-feature.tsx',
    source:
      "import { casesQuery } from '@/features/cases/api/cases';\n\nexport const x = casesQuery;\n",
  },
  {
    rule: 'web-shared-no-app-or-features',
    file: 'apps/web/src/shared/ui/uses-feature.ts',
    source: "import { CaseList } from '@/features/cases';\n\nexport const x = CaseList;\n",
  },
  {
    rule: 'web-shared-no-app-or-features',
    file: 'apps/web/src/shared/ui/uses-app.ts',
    source: "import { page } from '@/app/(app)/cases/page';\n\nexport const x = page;\n",
  },
  {
    rule: 'web-shared-no-app-or-features',
    file: 'apps/web/src/shared/ui/uses-entity.ts',
    source:
      "import { sessionQuery } from '@/entities/session';\n\nexport const x = sessionQuery;\n",
  },
  {
    rule: 'web-feature-edges:auth',
    file: 'apps/web/src/features/auth/hooks/uses-approvals.ts',
    source: "import { approvals } from '@/features/approvals';\n\nexport const x = approvals;\n",
  },
  {
    rule: 'web-feature-edges:workspace',
    file: 'apps/web/src/features/workspace/ui/uses-navigation.tsx',
    source: "import { navigation } from '@/features/navigation';\n\nexport const x = navigation;\n",
  },
  {
    rule: 'web-feature-edges',
    file: 'apps/web/src/features/audit/ui/uses-navigation.tsx',
    source: "import { navigation } from '@/features/navigation';\n\nexport const x = navigation;\n",
  },
  {
    rule: 'web-feature-edges',
    file: 'apps/web/src/features/reports/index.ts',
    source: "import { approvals } from '@/features/approvals';\n\nexport const x = approvals;\n",
  },
  {
    rule: 'web-entities-direction',
    file: 'apps/web/src/entities/person/api/uses-feature.ts',
    source: "import { CaseList } from '@/features/cases';\n\nexport const x = CaseList;\n",
  },
  {
    rule: 'web-entity-isolation',
    file: 'apps/web/src/entities/person/utils/uses-session.ts',
    source:
      "import { sameOffer } from '@/entities/session/rules';\n\nexport const x = sameOffer;\n",
  },
  {
    rule: 'web-entity-public-entry',
    file: 'apps/web/src/features/usage/ui/reaches-into-entity.tsx',
    source:
      "import { sessionQuery } from '@/entities/session/api/session';\n\nexport const x = sessionQuery;\n",
  },
  {
    rule: 'web-features-no-app',
    file: 'apps/web/src/features/cases/ui/uses-app.tsx',
    source: "import { page } from '@/app/(app)/cases/page';\n\nexport const x = page;\n",
  },
  {
    rule: 'web-no-components-folder',
    file: 'apps/web/src/features/cases/components/old-name.tsx',
    source: "import { Button } from '@/shared/ui/button';\n\nexport const x = Button;\n",
  },
  {
    rule: 'web-no-components-folder',
    file: 'apps/web/src/entities/case/components/old-name.tsx',
    source: "import { Button } from '@/shared/ui/button';\n\nexport const x = Button;\n",
  },
  {
    rule: 'web-no-form-devtools',
    file: 'apps/web/src/features/cases/ui/shows-form.tsx',
    source: "import { DevTool } from 'react-hook-form/devtools';\n\nexport const x = DevTool;\n",
  },
  {
    rule: 'web-no-route-handlers',
    file: 'apps/web/src/app/api/cases/route.ts',
    source: "import { client } from '@/shared/api';\n\nexport const GET = client;\n",
  },
  {
    rule: 'web-no-route-handlers',
    file: 'apps/web/src/app/(app)/cases/route.ts',
    source: "import { CaseList } from '@/features/cases';\n\nexport const GET = CaseList;\n",
  },
  {
    rule: 'web-no-route-handlers',
    file: 'apps/web/src/app/route.ts',
    source: 'export const GET = (): Response => new Response();\n',
  },
  {
    rule: 'web-no-route-handlers',
    file: 'apps/web/src/app/api/health.ts',
    source: 'export const GET = (): Response => new Response();\n',
  },
  {
    rule: 'web-proxy-headers-only',
    file: 'apps/web/src/proxy.ts',
    source: "import { client } from '@/shared/api';\n\nexport const proxy = client;\n",
  },
  {
    rule: 'web-no-stories-in-production',
    file: 'apps/web/src/features/usage/ui/uses-story.tsx',
    source: "import { story } from '@/shared/ui/button.stories';\n\nexport const x = story;\n",
  },
  {
    rule: 'web-no-stories-in-production',
    file: 'apps/web/src/shared/ui/uses-storybook-folder.ts',
    source: "import { view } from '../../../.storybook/catalog-view';\n\nexport const x = view;\n",
  },
  {
    rule: 'web-no-stories-in-production',
    file: 'apps/web/src/shared/ui/uses-storybook.ts',
    source: "import type * as sb from '@storybook/nextjs-vite';\n\nexport type X = typeof sb;\n",
  },
  {
    // `navigation` itself may import `approvals`.
    rule: 'web-story-own-feature',
    file: 'apps/web/src/features/navigation/ui/uses-approvals.stories.tsx',
    source: "import { approvals } from '@/features/approvals';\n\nexport const x = approvals;\n",
  },
  {
    rule: 'web-catalog-type-only',
    file: 'apps/web/.storybook/stories/uses-catalog.stories.tsx',
    source:
      "import { CatalogMarker } from '@caselens/catalog';\n\nexport const x = CatalogMarker;\n",
  },
  {
    rule: 'config-is-tooling-only',
    file: 'apps/api/src/platform/uses-config.ts',
    source:
      "import { preset } from '../../../../packages/config/vitest/index';\n\nexport const x = preset;\n",
  },
  {
    rule: 'no-unresolvable',
    file: 'apps/web/src/shared/ui/missing-alias.ts',
    source: "import { gone } from '@/shared/does-not-exist';\n\nexport const x = gone;\n",
  },
] as const satisfies readonly { rule: string; file: string; source: string | null }[];

interface FolderViolation {
  readonly rule: string;
  readonly file: string;
  readonly targets: readonly string[];
  /** The targets that the checker names, where it follows the import further. */
  readonly reported?: readonly string[];
  readonly typeOnly?: true;
}

const FEATURE_NOT_PURE = [
  ...DATA_PACKAGES,
  fakePackage('next'),
  SHARED_UI,
  SHARED_CLIENT,
  SHARED_SSE,
  SHARED_HOOK,
  `${FAKE_WORKSPACE}/api/runs.ts`,
  `${FAKE_WORKSPACE}/hooks/pane-context.ts`,
  `${FAKE_WORKSPACE}/ui/status.tsx`,
  `${FAKE_WORKSPACE}/testing/fake-source.ts`,
  SERVICE,
];
const ENTITY_NOT_PURE = [
  `${FAKE_SESSION}/api/session.ts`,
  `${FAKE_SESSION}/hooks/session-context.ts`,
  `${FAKE_SESSION}/ui/rejected-proposal.tsx`,
  `${FAKE_SESSION}/testing/fake-session.ts`,
];
const REACT_PACKAGES = ['react', 'react-dom', 'radix-ui'].map(fakePackage);

/** Directly in the folder, in a folder below it, and in a capability folder. */
const inFeature = (folder: string, extension = 'ts') => [
  `${FAKE_WORKSPACE}/${folder}/planted.${extension}`,
  `${FAKE_WORKSPACE}/${folder}/below/planted.${extension}`,
  `${FAKE_WORKSPACE}/stream/${folder}/planted.${extension}`,
];
const PURE_FOLDERS = ['utils', 'models', 'constants'];

const plant = (
  rule: string,
  files: readonly string[],
  targets: readonly string[],
): FolderViolation[] => files.map((file) => ({ rule, file, targets }));

/** The files in api/ of a feature that send and open nothing themselves. */
export const TRANSPORT_PASSED_IN = [
  'workspace/api/send-command.ts',
  'workspace/api/session-stream.ts',
  'workspace/api/run-events.ts',
  'workspace/api/surface-origin.ts',
];

/** The violations of the responsibility folders. Each names the import that the rule must report. */
export const FOLDER_VIOLATIONS: readonly FolderViolation[] = [
  ...PURE_FOLDERS.flatMap((folder) => [
    ...plant('web-pure-folders', inFeature(folder), [...REACT_PACKAGES, ...FEATURE_NOT_PURE]),
    ...plant('web-pure-folders', [`${FAKE_SESSION}/${folder}/planted.ts`], ENTITY_NOT_PURE),
    ...plant(
      'web-shared-pure-folders',
      [`${FAKE_WEB}/shared/${folder}/planted.ts`],
      [...REACT_PACKAGES, ...FEATURE_NOT_PURE, ...ENTITY_NOT_PURE],
    ),
    ...plant('web-pure-use-entity-rules', inFeature(folder), [`${FAKE_SESSION}/index.ts`]),
  ]),
  {
    rule: 'web-pure-folders',
    file: `${FAKE_WORKSPACE}/utils/indirect.ts`,
    targets: [`${FAKE_WORKSPACE}/utils/bridge.ts`],
    reported: [fakePackage('react')],
  },
  {
    rule: 'web-pure-folders',
    file: `${FAKE_WORKSPACE}/utils/types-renderer.ts`,
    targets: [RENDERER],
    reported: [fakePackage('react')],
    typeOnly: true,
  },
  ...plant(
    'web-entity-rules-pure',
    [`${FAKE_WEB}/entities/case/rules.ts`],
    [...REACT_PACKAGES, ...FEATURE_NOT_PURE, ...ENTITY_NOT_PURE],
  ),
  {
    rule: 'web-entity-rules-pure',
    file: `${FAKE_WEB}/entities/policy/rules.ts`,
    targets: [`${FAKE_WEB}/entities/policy/utils/bridge.ts`],
    reported: [fakePackage('react')],
  },
  ...plant(
    'web-surface-at-pure',
    [`${FAKE_WEB}/features/audit/utils/surface-at.ts`],
    [...FEATURE_NOT_PURE, ...ENTITY_NOT_PURE],
  ),
  ...plant(
    'web-surface-at-no-react',
    [`${FAKE_WEB}/features/audit/utils/surface-at.ts`],
    REACT_PACKAGES,
  ),
  ...plant(
    'web-models-imports',
    [...inFeature('models'), `${FAKE_SESSION}/models/planted.ts`],
    [CONTRACTS, `${FAKE_WORKSPACE}/utils/explain.ts`, `${FAKE_WEB}/shared/models/tone.ts`],
  ),
  ...plant(
    'web-constants-imports',
    [...inFeature('constants'), `${FAKE_SESSION}/constants/planted.ts`],
    [CONTRACTS, `${FAKE_WORKSPACE}/utils/explain.ts`, `${FAKE_WEB}/shared/constants/words.ts`],
  ),
  ...plant(
    'web-schemas-imports',
    [...inFeature('schemas'), `${FAKE_SESSION}/schemas/planted.ts`],
    [
      ...UI_PACKAGES,
      ...DATA_PACKAGES,
      FORM_LIBRARY,
      RENDERER,
      SHARED_UI,
      SHARED_CLIENT,
      `${FAKE_WEB}/shared/utils/money.ts`,
      `${FAKE_WORKSPACE}/api/runs.ts`,
      `${FAKE_WORKSPACE}/hooks/pane-context.ts`,
      `${FAKE_WORKSPACE}/ui/status.tsx`,
    ],
  ),
  ...plant(
    'web-schemas-types-only',
    ['utils', 'api'].flatMap((folder) => [
      ...inFeature(folder),
      `${FAKE_SESSION}/${folder}/planted.ts`,
    ]),
    [FEATURE_SCHEMA, ENTITY_SCHEMA],
  ),
  ...plant(
    'web-zod-only-in-schemas',
    [
      ...['utils', 'models', 'api', 'hooks'].flatMap((folder) => inFeature(folder)),
      ...inFeature('ui', 'tsx'),
      `${FAKE_WEB}/shared/utils/planted.ts`,
    ],
    [ZOD],
  ),
  ...plant(
    'web-form-library',
    [
      ...['schemas', 'utils', 'models', 'api'].flatMap((folder) => inFeature(folder)),
      `${FAKE_WEB}/shared/utils/planted.ts`,
      `${FAKE_WEB}/app/(app)/cases/planted.tsx`,
    ],
    [FORM_LIBRARY],
  ),
  ...plant('web-schema-resolver-types', [SCHEMA_RESOLVER], [FORM_LIBRARY]),
  ...plant('web-error-checks-alone', [SHARED_ERROR_CHECKS], [CONTRACTS]),
  ...plant(
    'web-axios-only-in-shared-api',
    [
      ...inFeature('api'),
      `${FAKE_WEB}/shared/utils/planted.ts`,
      `${FAKE_WEB}/app/(app)/cases/planted.tsx`,
    ],
    [fakePackage('axios')],
  ),
  ...plant(
    'web-shared-api-public-entry',
    [...inFeature('api'), `${FAKE_WEB}/app/(app)/cases/planted.tsx`],
    [SHARED_API_ERROR],
  ),
  ...plant(
    'web-api-no-ui',
    [...inFeature('api'), `${FAKE_SESSION}/api/planted.ts`],
    [
      ...UI_PACKAGES,
      SHARED_UI,
      SHARED_HOOK,
      `${FAKE_WORKSPACE}/hooks/pane-context.ts`,
      `${FAKE_WORKSPACE}/ui/status.tsx`,
      `${FAKE_SESSION}/hooks/session-context.ts`,
    ],
  ),
  ...plant(
    'web-api-renderer-types',
    [...inFeature('api'), `${FAKE_SESSION}/api/planted.ts`],
    [RENDERER],
  ),
  ...plant(
    'web-api-transport-passed-in',
    TRANSPORT_PASSED_IN.map((file) => `${FAKE_WEB}/features/${file}`),
    [
      ...DATA_PACKAGES,
      SHARED_CLIENT,
      SHARED_SSE,
      `${FAKE_WORKSPACE}/api/runs.ts`,
      `${FAKE_AUTH}/index.ts`,
      `${FAKE_SESSION}/index.ts`,
    ],
  ),
  ...plant('web-services-no-ui', inFeature('services'), [
    ...UI_PACKAGES,
    SHARED_UI,
    SHARED_HOOK,
    SHARED_SSE,
    `${FAKE_WORKSPACE}/hooks/pane-context.ts`,
    `${FAKE_WORKSPACE}/ui/status.tsx`,
    `${FAKE_SESSION}/hooks/session-context.ts`,
    `${FAKE_SESSION}/ui/rejected-proposal.tsx`,
  ]),
  ...plant('web-services-transport-passed-in', inFeature('services'), [
    ...DATA_PACKAGES,
    SHARED_CLIENT,
    `${FAKE_WORKSPACE}/api/runs.ts`,
    `${FAKE_AUTH}/index.ts`,
    `${FAKE_SESSION}/index.ts`,
  ]),
  ...plant(
    'web-components-no-services',
    [
      ...inFeature('api'),
      ...inFeature('ui', 'tsx'),
      `${FAKE_SESSION}/api/planted.ts`,
      `${FAKE_SESSION}/ui/planted.tsx`,
    ],
    [SERVICE],
  ),
  ...plant(
    'web-hooks-no-components',
    [...inFeature('hooks'), `${FAKE_SESSION}/hooks/planted.ts`],
    [SHARED_UI, `${FAKE_WORKSPACE}/ui/status.tsx`, `${FAKE_SESSION}/ui/rejected-proposal.tsx`],
  ),
  ...plant(
    'web-components-api',
    [...inFeature('ui', 'tsx'), `${FAKE_SESSION}/ui/planted.tsx`],
    [SHARED_SSE, `${FAKE_WORKSPACE}/api/runs.ts`, `${FAKE_SESSION}/api/session.ts`],
  ),
  ...LAYERED.flatMap(({ planted, api, mapper, repository, hook, component }) => [
    ...plant(
      'web-layered-api-importers',
      planted('ui', 'hooks', 'mappers', 'utils', 'models', 'constants', 'testing'),
      [api],
    ),
    ...plant(
      'web-layered-mapper-importers',
      planted('ui', 'hooks', 'api', 'utils', 'models', 'constants'),
      [mapper],
    ),
    ...plant(
      'web-layered-repository-importers',
      planted('ui', 'api', 'mappers', 'utils', 'models', 'constants', 'testing'),
      [repository],
    ),
    ...plant(
      'web-layered-query-in-hooks',
      planted('ui', 'api', 'mappers', 'repositories', 'utils'),
      [fakePackage('@tanstack/react-query')],
    ),
    ...plant('web-layered-no-ui', planted('mappers', 'repositories'), [
      ...UI_PACKAGES,
      fakePackage('axios'),
      SHARED_UI,
      SHARED_HOOK,
      SHARED_SSE,
      hook,
      component,
    ]),
  ]),
  ...plant(
    'web-no-testing-in-production',
    [
      `${FAKE_WORKSPACE}/index.ts`,
      ...inFeature('ui', 'tsx'),
      `${FAKE_SESSION}/hooks/planted.ts`,
      `${FAKE_WEB}/app/(app)/cases/planted.tsx`,
    ],
    [`${FAKE_WORKSPACE}/testing/fake-source.ts`],
  ),
];

/** One source for each planted file, with the imports of all its violations. */
function folderViolationFiles(): Files {
  const sources = new Map<string, { values: Set<string>; types: Set<string> }>();
  for (const { file, targets, typeOnly } of FOLDER_VIOLATIONS) {
    const source = sources.get(file) ?? { values: new Set(), types: new Set() };
    for (const target of targets) (typeOnly ? source.types : source.values).add(target);
    sources.set(file, source);
  }
  return Object.fromEntries(
    [...sources].map(([file, { values, types }]) => [file, importing([...values], [...types])]),
  );
}

const QUERY_HOOK_LIMIT = 'api/ uses queryOptions';
const REQUEST_LIMIT = 'sends no request itself';
const SERVER_SHAPE_LIMIT = 'know the shape of the server';

const lintFiles = (folder: string) => [
  ...inFeature(folder),
  `${FAKE_SESSION}/${folder}/planted.ts`,
];

/** Imports that only `pnpm lint` can judge, because dependency-cruiser sees no names. */
export const LINT_VIOLATIONS: readonly { file: string; source: string; message: string }[] = [
  ...lintFiles('api').flatMap((file) =>
    [
      "import { useQuery } from '@tanstack/react-query';\n",
      "import { queryOptions, useMutation } from '@tanstack/react-query';\n",
      "import * as query from '@tanstack/react-query';\n",
    ].map((source) => ({ file, source, message: QUERY_HOOK_LIMIT })),
  ),
  ...['hooks', 'ui', 'services']
    .flatMap(lintFiles)
    .flatMap((file) =>
      [
        "import { httpClient } from '@/shared/api';\n",
        "import { ApiError, httpClient } from '@/shared/api';\n",
        "import { httpClient } from '@/shared/api/index';\n",
      ].map((source) => ({ file, source, message: REQUEST_LIMIT })),
    ),
  {
    file: `${FAKE_AUTH}/ui/session-boundary.tsx`,
    source: "import { httpClient } from '@/shared/api';\n",
    message: REQUEST_LIMIT,
  },
  ...LAYERED.flatMap(({ planted, serverShapes }) => [
    ...planted('mappers', 'repositories', 'hooks', 'ui', 'utils').map((file) => ({
      file,
      source: "import { httpClient } from '@/shared/api';\n",
      message: REQUEST_LIMIT,
    })),
    ...planted('constants', 'hooks', 'models', 'ui', 'utils').flatMap((file) =>
      serverShapes.map((name) => ({
        file,
        source: `import type { ${name} } from '@caselens/contracts';\n`,
        message: SERVER_SHAPE_LIMIT,
      })),
    ),
  ]),
  // A later block replaces the options of an earlier one, so the older limits must be repeated.
  ...['api', 'hooks', 'ui', 'services'].flatMap((folder) => [
    {
      file: `${FAKE_WORKSPACE}/${folder}/planted.ts`,
      source: "import { env } from 'node:process';\n",
      message: 'Environment variables may only be read',
    },
    {
      file: `${FAKE_WORKSPACE}/${folder}/planted.ts`,
      source: "import { x } from '../../audit/index';\n",
      message: 'Use the @/ alias',
    },
  ]),
];

/** Imports that the same limits allow. */
export const LINT_CLEAN: readonly { file: string; source: string }[] = [
  {
    file: `${FAKE_WORKSPACE}/api/planted.ts`,
    source: [
      "import type { QueryClient } from '@tanstack/react-query';",
      "import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';",
      "import { httpClient } from '@/shared/api';\n",
    ].join('\n'),
  },
  {
    file: `${FAKE_WORKSPACE}/api/planted.test.ts`,
    source: "import { useQuery } from '@tanstack/react-query';\n",
  },
  ...LAYERED.flatMap(({ planted, serverShapes }) => [
    ...planted('api', 'mappers', 'repositories', 'testing').map((file) => ({
      file,
      source: `import type { ${serverShapes.join(', ')} } from '@caselens/contracts';\n`,
    })),
    ...planted('hooks', 'models', 'ui', 'utils').map((file) => ({
      file,
      source: "import type { ApprovalStatus, Role } from '@caselens/contracts';\n",
    })),
  ]),
  ...['hooks', 'ui', 'services'].flatMap((folder) => [
    {
      file: `${FAKE_WORKSPACE}/${folder}/planted.ts`,
      source: [
        "import { useQuery } from '@tanstack/react-query';",
        "import { ApiError, isUnauthenticated } from '@/shared/api';\n",
      ].join('\n'),
    },
    {
      file: `${FAKE_WORKSPACE}/${folder}/planted.test.tsx`,
      source: "import { httpClient } from '@/shared/api';\n",
    },
  ]),
];

const VIOLATION_SUPPORT_FILES: Files = {
  'node_modules/react-hook-form/devtools.js': 'module.exports = {};\n',
  [`${FAKE_WORKSPACE}/utils/bridge.ts`]: importing([fakePackage('react')]),
  [`${FAKE_WEB}/entities/policy/utils/bridge.ts`]: importing([fakePackage('react')]),
  // The layout guard must follow `@/` imports: Providers now reaches Axios through the alias.
  'apps/web/src/app/providers.tsx':
    "import { ApiContractError } from '@/shared/api';\n\nexport const Providers = ApiContractError;\n",
  'packages/catalog/src/cycle-b.ts':
    "import { a } from './cycle-a';\n\nexport const b = (): unknown => a;\n",
  'packages/config/vitest/index.ts': 'export const preset = {};\n',
};

export function violationFiles(): Files {
  return {
    ...VIOLATION_SUPPORT_FILES,
    ...folderViolationFiles(),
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
