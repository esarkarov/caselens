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
      '@tanstack/react-query',
      'axios',
      'react',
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
  '@tanstack/react-query',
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
  'apps/web/tsconfig.json': WEB_TSCONFIG,
  'apps/web/src/app/layout.tsx':
    "import { Providers } from '@/shared/lib/providers';\n\nexport const layout = Providers;\n",
  'apps/web/src/app/(app)/cases/page.tsx':
    "import { CaseList } from '@/features/cases';\n\nexport const page = CaseList;\n",
  'apps/web/src/shared/lib/providers.tsx':
    "import { ApiContractError } from '@/shared/api-client/contract-error';\n\nexport const Providers = ApiContractError;\n",
  'apps/web/src/shared/ui/button.tsx': 'export const Button = 1;\n',
  'apps/web/src/features/cases/index.ts':
    "import { casesQuery } from './queries';\n\nexport const CaseList = casesQuery;\n",
  'apps/web/src/features/cases/queries.ts':
    "import { client } from '@/shared/api-client';\n\nexport const casesQuery = client;\n",
  'apps/web/src/features/approvals/index.ts':
    "import { Button } from '@/shared/ui/button';\n\nexport const approvals = Button;\n",
  'apps/web/src/features/navigation/index.ts':
    "import { approvals } from '@/features/approvals';\n\nexport const navigation = approvals;\n",
  'apps/web/src/features/workspace/domain/outcome.ts':
    "import { sameOffer } from '@/entities/session/rules';\n\nexport const outcome = sameOffer;\n",
  'apps/web/src/features/workspace/application/stream.ts':
    "import type { view } from '@caselens/renderer';\n\nimport { sameOffer } from '@/entities/session/rules';\n\nimport { outcome } from '../domain/outcome';\n\nexport type View = typeof view;\nexport const stream = [sameOffer, outcome];\n",
  'apps/web/src/features/workspace/infrastructure/queries.ts':
    "import { sessionQuery } from '@/entities/session';\n\nimport { outcome } from '../domain/outcome';\n\nexport const commands = [sessionQuery, outcome];\n",
  'apps/web/src/features/workspace/use-commands.ts':
    "import { useMemo } from 'react';\n\nimport { stream } from './application/stream';\nimport { commands } from './infrastructure/queries';\n\nexport const useCommands = [useMemo, stream, commands];\n",
  'apps/web/src/features/workspace/components/panel.tsx':
    "import { useCommands } from '../use-commands';\n\nexport const Panel = useCommands;\n",
  'apps/web/src/features/workspace/components/panel.test.tsx':
    "import { stream } from '../application/stream';\n\nexport const x = stream;\n",
  'apps/web/src/entities/session/offer.ts':
    "import { Marker } from '@caselens/contracts';\n\nexport const sameOffer = Marker;\n",
  'apps/web/src/entities/session/rules.ts': "export { sameOffer } from './offer';\n",
  'apps/web/src/entities/session/session-queries.ts':
    "import { queryOptions } from '@tanstack/react-query';\n\nimport { client } from '@/shared/api-client';\n\nexport const sessionQuery = [queryOptions, client];\n",
  'apps/web/src/entities/session/components/rejected-proposal.tsx':
    "import { createElement } from 'react';\n\nimport { sameOffer } from '../offer';\n\nexport const RejectedProposal = [createElement, sameOffer];\n",
  'apps/web/src/entities/session/index.ts':
    "export { RejectedProposal } from './components/rejected-proposal';\nexport { sessionQuery } from './session-queries';\n",
  'apps/web/src/shared/lib/use-width.ts':
    "import { useMemo } from 'react';\n\nexport const useWidth = useMemo;\n",
  'apps/web/src/shared/api-client/contract-error.ts':
    'export class ApiContractError extends Error {}\n',
  'apps/web/src/shared/api-client/index.ts':
    "import axios from 'axios';\nimport { Marker } from '@caselens/contracts';\n\nexport { ApiContractError } from './contract-error';\nexport const client = [axios, Marker];\n",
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
    rule: 'web-layout-no-api-client',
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
    file: 'apps/web/src/features/approvals/reaches-into-cases.ts',
    source:
      "import { casesQuery } from '@/features/cases/queries';\n\nexport const x = casesQuery;\n",
  },
  {
    rule: 'web-feature-public-entry',
    file: 'apps/web/src/app/(app)/cases/reaches-into-feature.tsx',
    source:
      "import { casesQuery } from '@/features/cases/queries';\n\nexport const x = casesQuery;\n",
  },
  {
    rule: 'web-shared-no-app-or-features',
    file: 'apps/web/src/shared/lib/uses-feature.ts',
    source: "import { CaseList } from '@/features/cases';\n\nexport const x = CaseList;\n",
  },
  {
    rule: 'web-shared-no-app-or-features',
    file: 'apps/web/src/shared/lib/uses-app.ts',
    source: "import { page } from '@/app/(app)/cases/page';\n\nexport const x = page;\n",
  },
  {
    rule: 'web-shared-no-app-or-features',
    file: 'apps/web/src/shared/lib/uses-entity.ts',
    source:
      "import { sessionQuery } from '@/entities/session';\n\nexport const x = sessionQuery;\n",
  },
  {
    rule: 'web-feature-edges:auth',
    file: 'apps/web/src/features/auth/uses-approvals.ts',
    source: "import { approvals } from '@/features/approvals';\n\nexport const x = approvals;\n",
  },
  {
    rule: 'web-feature-edges',
    file: 'apps/web/src/features/reports/index.ts',
    source: "import { approvals } from '@/features/approvals';\n\nexport const x = approvals;\n",
  },
  {
    rule: 'web-entities-direction',
    file: 'apps/web/src/entities/person/uses-feature.ts',
    source: "import { CaseList } from '@/features/cases';\n\nexport const x = CaseList;\n",
  },
  {
    rule: 'web-entity-isolation',
    file: 'apps/web/src/entities/person/uses-session.ts',
    source:
      "import { sameOffer } from '@/entities/session/rules';\n\nexport const x = sameOffer;\n",
  },
  {
    rule: 'web-entity-public-entry',
    file: 'apps/web/src/features/usage/components/reaches-into-entity.tsx',
    source:
      "import { sessionQuery } from '@/entities/session/session-queries';\n\nexport const x = sessionQuery;\n",
  },
  {
    rule: 'web-entity-rules-pure',
    file: 'apps/web/src/entities/policy/rules.ts',
    source: "export { PolicyBadge } from './components/policy-badge';\n",
  },
  {
    rule: 'web-rules-use-entity-rules',
    file: 'apps/web/src/features/workspace/domain/uses-entity-index.ts',
    source:
      "import type { sessionQuery } from '@/entities/session';\n\nexport type X = typeof sessionQuery;\n",
  },
  {
    rule: 'web-domain-pure',
    file: 'apps/web/src/features/workspace/domain/uses-entity-index.ts',
    source: null,
  },
  {
    rule: 'web-rules-use-entity-rules',
    file: 'apps/web/src/features/workspace/application/uses-entity-index.ts',
    source:
      "import { sessionQuery } from '@/entities/session';\n\nexport const x = sessionQuery;\n",
  },
  {
    rule: 'web-rules-use-entity-rules',
    file: 'apps/web/src/features/audit/case-timeline.ts',
    source:
      "import { sessionQuery } from '@/entities/session';\n\nexport const x = sessionQuery;\n",
  },
  {
    rule: 'web-domain-pure',
    file: 'apps/web/src/features/workspace/domain/uses-shared-hook.ts',
    source: "import { useWidth } from '@/shared/lib/use-width';\n\nexport const x = useWidth;\n",
  },
  {
    rule: 'web-domain-pure',
    file: 'apps/web/src/features/workspace/domain/types-renderer.ts',
    source: "import type { view } from '@caselens/renderer';\n\nexport type X = typeof view;\n",
  },
  {
    rule: 'web-application-ports',
    file: 'apps/web/src/features/workspace/application/uses-infrastructure.ts',
    source: "import { commands } from '../infrastructure/queries';\n\nexport const x = commands;\n",
  },
  {
    rule: 'web-application-ports',
    file: 'apps/web/src/features/workspace/application/uses-shared-hook.ts',
    source: "import { useWidth } from '@/shared/lib/use-width';\n\nexport const x = useWidth;\n",
  },
  {
    rule: 'web-application-no-react',
    file: 'apps/web/src/features/workspace/application/uses-react.ts',
    source: "import { createElement } from 'react';\n\nexport const x = createElement;\n",
  },
  {
    rule: 'web-application-renderer-types',
    file: 'apps/web/src/features/workspace/application/uses-renderer.ts',
    source: "import { view } from '@caselens/renderer';\n\nexport const x = view;\n",
  },
  {
    rule: 'web-infrastructure-direction',
    file: 'apps/web/src/features/workspace/infrastructure/uses-application.ts',
    source: "import { stream } from '../application/stream';\n\nexport const x = stream;\n",
  },
  {
    rule: 'web-components-no-application',
    file: 'apps/web/src/features/workspace/components/uses-application.tsx',
    source: "import type { View } from '../application/stream';\n\nexport type X = View;\n",
  },
  {
    rule: 'web-plain-module-no-ui',
    file: 'apps/web/src/features/audit/types-shared-ui.ts',
    source: "import type { Button } from '@/shared/ui/button';\n\nexport type X = typeof Button;\n",
  },
  {
    rule: 'web-features-no-app',
    file: 'apps/web/src/features/cases/uses-app.ts',
    source: "import { page } from '@/app/(app)/cases/page';\n\nexport const x = page;\n",
  },
  {
    rule: 'web-no-route-handlers',
    file: 'apps/web/src/app/api/cases/route.ts',
    source: "import { client } from '@/shared/api-client';\n\nexport const GET = client;\n",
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
    source: "import { client } from '@/shared/api-client';\n\nexport const proxy = client;\n",
  },
  {
    rule: 'config-is-tooling-only',
    file: 'apps/api/src/platform/uses-config.ts',
    source:
      "import { preset } from '../../../../packages/config/vitest/index';\n\nexport const x = preset;\n",
  },
  {
    rule: 'no-unresolvable',
    file: 'apps/web/src/shared/lib/missing-alias.ts',
    source: "import { gone } from '@/shared/does-not-exist';\n\nexport const x = gone;\n",
  },
] as const satisfies readonly { rule: string; file: string; source: string | null }[];

const VIOLATION_SUPPORT_FILES: Files = {
  // The layout guard must follow `@/` imports: Providers now reaches Axios through the alias.
  'apps/web/src/shared/lib/providers.tsx':
    "import { ApiContractError } from '@/shared/api-client';\n\nexport const Providers = ApiContractError;\n",
  'apps/web/src/entities/policy/components/policy-badge.tsx':
    "import { createElement } from 'react';\n\nexport const PolicyBadge = createElement;\n",
  'packages/catalog/src/cycle-b.ts':
    "import { a } from './cycle-a';\n\nexport const b = (): unknown => a;\n",
  'packages/config/vitest/index.ts': 'export const preset = {};\n',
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
