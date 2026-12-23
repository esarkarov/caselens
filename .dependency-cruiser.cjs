/**
 * Import-graph boundary rules for CaseLens (ADR 0002, ADR 0003).
 * Environment-variable access (rule 3) is checked by the ESLint half of
 * scripts/check-boundaries.mjs because it is not an import.
 */

const ALLOWED_WORKSPACE_DEPS = {
  'packages/contracts': [],
  'packages/catalog': ['packages/contracts'],
  'packages/renderer': ['packages/catalog', 'packages/contracts'],
  'packages/agent': ['packages/catalog', 'packages/contracts'],
  'packages/db': ['packages/contracts'],
  'packages/fixtures': ['packages/contracts'],
  'packages/evals': [
    'packages/agent',
    'packages/catalog',
    'packages/fixtures',
    'packages/contracts',
  ],
  'packages/config': [],
  'apps/web': ['packages/renderer', 'packages/contracts', 'packages/catalog'],
  'apps/api': [
    'packages/agent',
    'packages/catalog',
    'packages/contracts',
    'packages/db',
    'packages/fixtures',
  ],
};

/** @param {string} names alternation of npm package names */
const npm = (names) => `((^|/)node_modules/|^)(${names})(/|$)`;

const TEST_FILES = '\\.test\\.tsx?$';

/** Web source root; `@/*` in apps/web/tsconfig.json maps here. */
const WEB = '^apps/web/src/';

/** Route handlers: any route.* file under app/, and anything under app/api/ (ADR 0009). */
const WEB_ROUTE_HANDLERS = [
  `${WEB}app/route\\.[cm]?[jt]sx?$`,
  `${WEB}app/.*/route\\.[cm]?[jt]sx?$`,
  `${WEB}app/api/`,
];

/** The request interceptor and the policy it sets. */
const WEB_PROXY = `${WEB}(proxy|content-security-policy)\\.ts$`;

const WEB_NO_ROUTE_HANDLERS_COMMENT =
  'The web app has no route handlers and no app/api/: /api is rewritten to Fastify (ADR 0009).';

const workspaceGraphRules = Object.entries(ALLOWED_WORKSPACE_DEPS).map(([from, allowed]) => ({
  name: `workspace-graph:${from}`,
  comment: `${from} may only depend on: ${allowed.join(', ') || 'nothing in the workspace'}`,
  severity: 'error',
  from: { path: `^${from}/` },
  to: {
    path: '^(apps|packages|tests)/',
    pathNot: [`^${from}/`, '^packages/config/', ...allowed.map((target) => `^${target}/`)],
  },
}));

module.exports = {
  forbidden: [
    ...workspaceGraphRules,
    {
      name: 'config-is-tooling-only',
      comment: 'packages/config holds presets for tooling files; source code never imports it.',
      severity: 'error',
      from: { path: '^(apps|packages|tests)/[^/]+/src/' },
      to: { path: '^packages/config/' },
    },
    {
      name: 'ai-sdk-only-in-agent',
      comment: 'Only packages/agent may import the AI SDK (ai, @ai-sdk/*).',
      severity: 'error',
      from: { pathNot: '^packages/agent/' },
      to: { path: npm('ai|@ai-sdk/[^/]+') },
    },
    {
      name: 'drizzle-only-in-db',
      comment:
        'Only packages/db may import drizzle-orm, drizzle-kit or the PostgreSQL driver (pg).',
      severity: 'error',
      from: { pathNot: '^packages/db/' },
      to: { path: npm('drizzle-orm|drizzle-kit|pg|@types/pg|postgres') },
    },
    {
      name: 'better-auth-only-in-platform-auth',
      comment:
        'Only apps/api/src/platform/auth may import Better Auth (ADR 0007); never packages/db.',
      severity: 'error',
      from: { pathNot: '^apps/api/src/platform/auth/' },
      to: { path: npm('better-auth|@better-auth/[^/]+') },
    },
    {
      name: 'contracts-only-zod',
      comment: 'packages/contracts source may import zod and nothing else.',
      severity: 'error',
      from: { path: '^packages/contracts/src/', pathNot: TEST_FILES },
      to: { pathNot: ['^packages/contracts/', npm('zod')] },
    },
    {
      name: 'agent-no-db-or-http-framework',
      comment: 'packages/agent receives data through injected ports; never db or Fastify.',
      severity: 'error',
      from: { path: '^packages/agent/' },
      to: { path: ['^packages/db/', npm('fastify|@fastify/[^/]+|drizzle-orm|pg|postgres')] },
    },
    {
      name: 'catalog-no-react',
      comment: 'packages/catalog holds component definitions, not React components (spec 7.2).',
      severity: 'error',
      from: { path: '^packages/catalog/' },
      to: { path: npm('react|react-dom|next') },
    },
    {
      name: 'renderer-browser-only',
      comment:
        'packages/renderer is a framework-agnostic browser library: no HTTP server or Next.js imports (spec 7.2).',
      severity: 'error',
      from: { path: '^packages/renderer/' },
      to: { path: npm('fastify|@fastify/[^/]+|next') },
    },
    {
      name: 'api-no-ui-frameworks',
      comment: 'apps/api must not contain UI components (spec 7.2).',
      severity: 'error',
      from: { path: '^apps/api/' },
      to: { path: npm('react|react-dom|next|@caselens/renderer') },
    },
    {
      name: 'web-catalog-type-only',
      comment: 'apps/web may import @caselens/catalog for types only.',
      severity: 'error',
      from: { path: '^apps/web/' },
      to: { path: '^packages/catalog/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'web-layout-no-api-client',
      comment:
        'The root layout ships on every route, so nothing it imports may reach Axios or the contracts schemas (Zod).',
      severity: 'error',
      from: { path: '^apps/web/src/app/layout\\.tsx$' },
      to: { path: ['^packages/contracts/', npm('axios|zod')], reachable: true },
    },
    {
      name: 'web-proxy-headers-only',
      comment:
        'The Next.js proxy sets headers and the CSP nonce only: it reaches Next.js and its policy module, nothing that reads data (ADR 0009, amendment of 2026-12-22).',
      severity: 'error',
      from: { path: WEB_PROXY },
      to: { pathNot: [npm('next'), WEB_PROXY] },
    },
    {
      name: 'api-feature-isolation',
      comment: "An API feature may use another feature only through that feature's index.ts.",
      severity: 'error',
      from: { path: '^apps/api/src/features/([^/]+)/' },
      to: {
        path: '^apps/api/src/features/[^/]+/',
        pathNot: ['^apps/api/src/features/$1/', '^apps/api/src/features/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'api-feature-type-only',
      comment:
        'An API feature takes only types from another feature; runtime.ts and app.ts wire the instances.',
      severity: 'error',
      from: { path: '^apps/api/src/features/([^/]+)/', pathNot: TEST_FILES },
      to: {
        path: '^apps/api/src/features/[^/]+/',
        pathNot: '^apps/api/src/features/$1/',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'api-feature-no-auth-runtime',
      comment:
        'Only the route files of an API feature (routes.ts, <x>-routes.ts) load platform/auth; other feature files take types from it.',
      severity: 'error',
      from: {
        path: '^apps/api/src/features/[^/]+/',
        pathNot: [
          '^apps/api/src/features/[^/]+/routes\\.ts$',
          '^apps/api/src/features/[^/]+/[^/]+-routes\\.ts$',
        ],
      },
      to: { path: '^apps/api/src/platform/auth/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'api-platform-no-features',
      comment: 'apps/api/src/platform lies under the features and imports none of them.',
      severity: 'error',
      from: { path: '^apps/api/src/platform/', pathNot: TEST_FILES },
      to: { path: '^apps/api/src/features/' },
    },
    {
      name: 'web-feature-isolation',
      comment: "A web feature may use another feature only through that feature's index.ts.",
      severity: 'error',
      from: { path: `${WEB}features/([^/]+)/` },
      to: {
        path: `${WEB}features/[^/]+/`,
        pathNot: [`${WEB}features/$1/`, `${WEB}features/[^/]+/index\\.ts$`],
      },
    },
    {
      name: 'web-feature-public-entry',
      comment: "Code outside features/ reaches a web feature only through that feature's index.ts.",
      severity: 'error',
      from: { path: WEB, pathNot: `${WEB}features/` },
      to: { path: `${WEB}features/[^/]+/`, pathNot: `${WEB}features/[^/]+/index\\.ts$` },
    },
    {
      name: 'web-shared-no-app-or-features',
      comment: 'Web imports flow app -> features -> shared; shared never imports app or features.',
      severity: 'error',
      from: { path: `${WEB}shared/` },
      to: { path: `${WEB}(app|features)/` },
    },
    {
      name: 'web-features-no-app',
      comment: 'Web imports flow app -> features -> shared; a feature never imports app.',
      severity: 'error',
      from: { path: `${WEB}features/` },
      to: { path: `${WEB}app/` },
    },
    {
      name: 'web-no-route-handlers',
      comment: WEB_NO_ROUTE_HANDLERS_COMMENT,
      severity: 'error',
      from: { path: WEB_ROUTE_HANDLERS },
      to: {},
    },
    {
      name: 'web-no-route-handlers',
      comment: `${WEB_NO_ROUTE_HANDLERS_COMMENT} This twin catches a handler that imports nothing.`,
      severity: 'error',
      from: { path: WEB_ROUTE_HANDLERS, orphan: true },
      to: {},
    },
    {
      name: 'public-entry-only',
      comment: 'Cross-package imports must land on the public entry (src/index.ts).',
      severity: 'error',
      from: { path: '^(apps|packages|tests)/([^/]+)/' },
      to: {
        path: '^packages/[^/]+/',
        pathNot: ['^$1/$2/', '^packages/config/', '^packages/[^/]+/src/index\\.ts$'],
      },
    },
    {
      name: 'no-relative-cross-package',
      comment: 'Import other workspace packages by name, never by relative path.',
      severity: 'error',
      from: { path: '^(apps|packages|tests)/([^/]+)/' },
      to: {
        path: '^(apps|packages|tests)/',
        pathNot: '^$1/$2/',
        dependencyTypes: ['local'],
      },
    },
    {
      name: 'tests-no-source-imports',
      comment: 'tests/* drive running apps or scripts; they never import app/package internals.',
      severity: 'error',
      from: { path: '^tests/' },
      to: { path: '^(apps|packages)/', pathNot: '^packages/config/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-unresolvable',
      comment:
        'Unresolvable imports usually mean a deep import blocked by an exports map, or an @/ alias that does not resolve.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-undeclared-dependency',
      comment: "Every npm import must be declared in the importing package's package.json.",
      severity: 'error',
      from: {},
      to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: '^(apps|packages|tests)/[^/]+/(dist|\\.next|coverage|\\.turbo|playwright-report|test-results)/',
    },
    tsPreCompilationDeps: true,
    // Resolves the web app's `@/*` alias (tsconfig `paths`). Relative to the cruise root.
    // An alias that fails to resolve is reported by `no-unresolvable`, never dropped.
    tsConfig: { fileName: 'apps/web/tsconfig.json' },
    moduleSystems: ['es6', 'cjs'],
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
      extensions: ['.ts', '.tsx', '.d.ts', '.js', '.mjs', '.cjs', '.json'],
    },
    skipAnalysisNotInRules: true,
  },
};
