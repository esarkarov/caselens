/**
 * Import-graph boundary rules for CaseLens (ADR 0002, ADR 0003, ADR 0015, ADR 0016).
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

/**
 * The imports between web features, which only shrink (ADR 0015). Remove an entry when its last
 * import is gone; a new one needs the owner's approval.
 */
const FEATURE_EDGES = {
  audit: ['navigation'],
  auth: ['navigation'],
  navigation: ['approvals'],
  workspace: ['auth', 'navigation'],
};

const WEB_FEATURE = `${WEB}features/[^/]+/`;
const WEB_SLICE = `${WEB}(features|entities)/[^/]+/`;
const WEB_HOOK = `${WEB}.*/use-[^/]+\\.ts$`;
const WEB_IMPURE_SHARED = `${WEB}shared/(ui|api-client|sse)/`;

/** Modules at the root of a slice that are not an entry, a hook, a query file or a test double. */
const WEB_PLAIN_MODULE = {
  path: `${WEB_SLICE}[^/]+\\.ts$`,
  pathNot: [
    TEST_FILES,
    `${WEB_SLICE}(index|use-[^/]+|[^/]*queries|fake-[^/]+)\\.ts$`,
    // Exceptions without an end date: the shell's React contexts, and a rule about the Query client.
    `${WEB}features/navigation/shell-context\\.ts$`,
    `${WEB}features/auth/session-end\\.ts$`,
  ],
};

const webFeatureEdgeRules = [
  ...Object.entries(FEATURE_EDGES).map(([from, allowed]) => ({
    name: `web-feature-edges:${from}`,
    comment: `The web feature ${from} may only import the features: ${allowed.join(', ')} (ADR 0015).`,
    severity: 'error',
    from: { path: `${WEB}features/${from}/`, pathNot: TEST_FILES },
    to: {
      path: WEB_FEATURE,
      pathNot: [from, ...allowed].map((target) => `${WEB}features/${target}/`),
    },
  })),
  {
    name: 'web-feature-edges',
    comment: 'A web feature without an entry in FEATURE_EDGES imports no other feature (ADR 0015).',
    severity: 'error',
    from: {
      path: `${WEB}features/([^/]+)/`,
      pathNot: [TEST_FILES, `${WEB}features/(${Object.keys(FEATURE_EDGES).join('|')})/`],
    },
    to: { path: WEB_FEATURE, pathNot: `${WEB}features/$1/` },
  },
];

/** A rule with "reachable" also follows indirect and type-only imports (ADR 0015). */
const webLayerRules = [
  {
    name: 'web-entities-direction',
    comment: 'Web imports flow app -> features -> entities -> shared.',
    severity: 'error',
    from: { path: `${WEB}entities/` },
    to: { path: `${WEB}(app|features)/` },
  },
  {
    name: 'web-entity-isolation',
    comment: 'A web entity never imports another entity.',
    severity: 'error',
    from: { path: `${WEB}entities/([^/]+)/` },
    to: { path: `${WEB}entities/[^/]+/`, pathNot: `${WEB}entities/$1/` },
  },
  {
    name: 'web-entity-public-entry',
    comment: 'A web entity is reached only through its index.ts or, for pure code, its rules.ts.',
    severity: 'error',
    from: { path: WEB, pathNot: `${WEB}entities/` },
    to: {
      path: `${WEB}entities/[^/]+/`,
      pathNot: `${WEB}entities/[^/]+/(index|rules)\\.ts$`,
    },
  },
  {
    name: 'web-entity-rules-pure',
    comment: "An entity's rules.ts reaches no UI, query or transport code.",
    severity: 'error',
    from: { path: `${WEB}entities/[^/]+/rules\\.ts$` },
    to: {
      path: [npm('react|react-dom|next|radix-ui|@tanstack/[^/]+|axios'), WEB_IMPURE_SHARED],
      reachable: true,
    },
  },
  {
    name: 'web-rules-use-entity-rules',
    comment:
      'Domain, application and plain modules of a feature use only the rules.ts of an entity: its index.ts reaches React and TanStack Query.',
    severity: 'error',
    from: {
      path: [`${WEB_FEATURE}(domain|application)/`, `${WEB_FEATURE}[^/]+\\.ts$`],
      pathNot: WEB_PLAIN_MODULE.pathNot,
    },
    to: { path: `${WEB}entities/[^/]+/`, pathNot: `${WEB}entities/[^/]+/rules\\.ts$` },
  },
  {
    name: 'web-domain-pure',
    comment: 'domain/ reaches no UI, query or transport code, no hook and no other layer.',
    severity: 'error',
    from: { path: `${WEB_SLICE}domain/`, pathNot: TEST_FILES },
    to: {
      path: [
        npm('react|react-dom|next|radix-ui|@tanstack/[^/]+|axios'),
        WEB_IMPURE_SHARED,
        `${WEB_SLICE}(application|infrastructure|components)/`,
        WEB_HOOK,
      ],
      reachable: true,
    },
  },
  {
    name: 'web-application-ports',
    comment:
      'application/ takes transport as arguments. React is in the two rules below, because the types of the renderer reach it.',
    severity: 'error',
    from: { path: `${WEB_SLICE}application/`, pathNot: TEST_FILES },
    to: {
      path: [
        npm('next|@tanstack/[^/]+|axios'),
        WEB_IMPURE_SHARED,
        `${WEB}.*\\.tsx$`,
        `${WEB_SLICE}(infrastructure|components)/`,
        WEB_HOOK,
      ],
      reachable: true,
    },
  },
  {
    name: 'web-application-no-react',
    comment: 'application/ is plain TypeScript.',
    severity: 'error',
    from: { path: `${WEB_SLICE}application/`, pathNot: TEST_FILES },
    to: { path: npm('react|react-dom|radix-ui') },
  },
  {
    name: 'web-application-renderer-types',
    comment: 'application/ may import @caselens/renderer for types only.',
    severity: 'error',
    from: { path: `${WEB_SLICE}application/`, pathNot: TEST_FILES },
    to: { path: '^packages/renderer/', dependencyTypesNot: ['type-only'] },
  },
  {
    name: 'web-infrastructure-direction',
    comment: 'infrastructure/ imports domain and transport; never UI, hooks or application code.',
    severity: 'error',
    from: { path: `${WEB_SLICE}infrastructure/`, pathNot: TEST_FILES },
    to: {
      path: [
        npm('react|react-dom|next|radix-ui'),
        `${WEB}shared/ui/`,
        `${WEB_SLICE}(application|components)/`,
        WEB_HOOK,
      ],
    },
  },
  {
    name: 'web-components-no-application',
    comment:
      'components/ never imports application/, types included; it uses the hooks, which reach application/, so only direct imports count.',
    severity: 'error',
    from: { path: `${WEB_SLICE}components/`, pathNot: TEST_FILES },
    to: { path: `${WEB_SLICE}application/` },
  },
  {
    name: 'web-plain-module-no-ui',
    comment: 'A plain module of a slice imports no React, TanStack Query, shared/ui or component.',
    severity: 'error',
    from: WEB_PLAIN_MODULE,
    to: {
      path: [
        npm('react|react-dom|radix-ui|@tanstack/[^/]+'),
        `${WEB}shared/ui/`,
        `${WEB_SLICE}components/`,
      ],
    },
  },
];

/** Nothing or one capability folder. dependency-cruiser refuses `([^/]+/)?` as an unsafe pattern. */
const CAPABILITY = '([^/]+/|)';

/** @param {string} names responsibility folders of a slice, also inside a capability folder */
const sliceFolder = (names) => `${WEB_SLICE}${CAPABILITY}(${names})/`;

const WEB_TESTING = `${WEB}(.+/|)testing/`;
const WEB_SURFACE_AT = `${WEB}features/audit/utils/surface-at\\.ts$`;
const WEB_SESSION_BOUNDARY = `${WEB}features/auth/components/session-boundary\\.tsx$`;

const WEB_NOT_PURE = [
  npm('next|@tanstack/[^/]+|axios'),
  `${WEB}shared/(ui|api-client|sse|hooks)/`,
  sliceFolder('api|hooks|components|testing'),
  // The old places, until the workspace batches have emptied them.
  `${WEB_FEATURE}(application|infrastructure)/`,
  WEB_HOOK,
];

/** The files in api/ that hold query options or read an error. */
const WEB_API_FOR_COMPONENTS = [
  `${WEB}features/approvals/api/approvals\\.ts$`,
  `${WEB}features/audit/api/audit\\.ts$`,
  `${WEB}features/auth/api/sign-in-problem\\.ts$`,
  `${WEB}features/usage/api/usage\\.ts$`,
  `${WEB}features/workspace/api/session-reads\\.ts$`,
];

/**
 * The responsibility folders (ADR 0016, docs/architecture/frontend/folder-and-coding-standard.md).
 * tests/repo proves that every folder and package named in "path" here catches a planted import.
 */
const webFolderRules = [
  {
    name: 'web-pure-folders',
    comment:
      'utils/, models/ and constants/ of a slice reach no UI, query or transport code, no hook and no test double.',
    severity: 'error',
    from: { path: sliceFolder('utils|models|constants'), pathNot: [TEST_FILES, WEB_SURFACE_AT] },
    to: { path: [npm('react|react-dom|radix-ui'), ...WEB_NOT_PURE], reachable: true },
  },
  {
    name: 'web-surface-at-pure',
    comment:
      'surface-at.ts uses createSurfaceStore of the renderer, a package that also reaches React and Radix UI. The rest of web-pure-folders holds.',
    severity: 'error',
    from: { path: WEB_SURFACE_AT },
    to: { path: WEB_NOT_PURE, reachable: true },
  },
  {
    name: 'web-surface-at-no-react',
    comment: 'surface-at.ts reaches React only through the renderer.',
    severity: 'error',
    from: { path: WEB_SURFACE_AT },
    to: { path: npm('react|react-dom|radix-ui') },
  },
  {
    name: 'web-shared-pure-folders',
    comment: 'utils/, models/ and constants/ of shared/ reach no UI, query or transport code.',
    severity: 'error',
    from: { path: `${WEB}shared/(utils|models|constants)/`, pathNot: TEST_FILES },
    to: { path: [npm('react|react-dom|radix-ui'), ...WEB_NOT_PURE], reachable: true },
  },
  {
    name: 'web-models-imports',
    comment: 'models/ imports only contract types and other models.',
    severity: 'error',
    from: { path: sliceFolder('models'), pathNot: TEST_FILES },
    to: { pathNot: ['^packages/contracts/', sliceFolder('models')] },
  },
  {
    name: 'web-models-imports',
    comment: 'models/ takes only types from @caselens/contracts.',
    severity: 'error',
    from: { path: sliceFolder('models'), pathNot: TEST_FILES },
    to: { path: '^packages/contracts/', dependencyTypesNot: ['type-only'] },
  },
  {
    name: 'web-constants-imports',
    comment: 'constants/ imports only contract types, models and other constants.',
    severity: 'error',
    from: { path: sliceFolder('constants'), pathNot: TEST_FILES },
    to: { pathNot: ['^packages/contracts/', sliceFolder('models|constants')] },
  },
  {
    name: 'web-constants-imports',
    comment: 'constants/ takes only types from @caselens/contracts.',
    severity: 'error',
    from: { path: sliceFolder('constants'), pathNot: TEST_FILES },
    to: { path: '^packages/contracts/', dependencyTypesNot: ['type-only'] },
  },
  {
    name: 'web-pure-use-entity-rules',
    comment:
      'utils/, models/ and constants/ of a feature use only the rules.ts of an entity: its index.ts reaches React and TanStack Query.',
    severity: 'error',
    from: {
      path: `${WEB_FEATURE}${CAPABILITY}(utils|models|constants)/`,
      pathNot: TEST_FILES,
    },
    to: { path: `${WEB}entities/[^/]+/`, pathNot: `${WEB}entities/[^/]+/rules\\.ts$` },
  },
  {
    name: 'web-api-no-ui',
    comment: 'api/ imports no React, Next.js or Radix UI, no hook and no component.',
    severity: 'error',
    from: { path: sliceFolder('api'), pathNot: TEST_FILES },
    to: {
      path: [
        npm('react|react-dom|next|radix-ui'),
        `${WEB}shared/(ui|hooks)/`,
        sliceFolder('hooks|components'),
        WEB_HOOK,
      ],
    },
  },
  {
    name: 'web-api-renderer-types',
    comment: 'api/ may import @caselens/renderer for types only.',
    severity: 'error',
    from: { path: sliceFolder('api'), pathNot: TEST_FILES },
    to: { path: '^packages/renderer/', dependencyTypesNot: ['type-only'] },
  },
  {
    name: 'web-api-transport-passed-in',
    comment:
      'Sending a command and running the session stream get their transport as an argument; types are allowed.',
    severity: 'error',
    from: { path: `${WEB}features/workspace/api/(send-command|session-stream)\\.ts$` },
    to: {
      path: [
        npm('axios|@tanstack/[^/]+'),
        `${WEB}shared/(api-client|sse)/`,
        `${WEB_FEATURE}${CAPABILITY}api/`,
        `${WEB}entities/[^/]+/`,
      ],
      pathNot: `${WEB}entities/[^/]+/rules\\.ts$`,
      dependencyTypesNot: ['type-only'],
    },
  },
  {
    name: 'web-hooks-no-components',
    comment: 'hooks/ never imports a component or shared/ui.',
    severity: 'error',
    from: { path: sliceFolder('hooks'), pathNot: TEST_FILES },
    to: { path: [sliceFolder('components'), `${WEB}shared/ui/`] },
  },
  {
    name: 'web-components-api',
    comment:
      'components/ imports from api/ only the files that hold query options or read an error, and never shared/sse.',
    severity: 'error',
    from: { path: sliceFolder('components'), pathNot: [TEST_FILES, WEB_SESSION_BOUNDARY] },
    to: { path: [`${WEB}shared/sse/`, sliceFolder('api')], pathNot: WEB_API_FOR_COMPONENTS },
  },
  {
    name: 'web-session-boundary-api',
    comment:
      'session-boundary.tsx ends a session, so it also uses these files of api/ and shared/sse. The rest of web-components-api holds.',
    severity: 'error',
    from: { path: WEB_SESSION_BOUNDARY },
    to: {
      path: sliceFolder('api'),
      pathNot: `${WEB}features/auth/api/(auth|session-channel|session-end)\\.ts$`,
    },
  },
  {
    name: 'web-no-testing-in-production',
    comment: 'Only tests and testing/ import testing/.',
    severity: 'error',
    from: { path: WEB, pathNot: [TEST_FILES, WEB_TESTING] },
    to: { path: WEB_TESTING },
  },
];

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
    ...webFeatureEdgeRules,
    ...webLayerRules,
    ...webFolderRules,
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
      comment:
        'Web imports flow app -> features -> entities -> shared; shared imports none of the others.',
      severity: 'error',
      from: { path: `${WEB}shared/` },
      to: { path: `${WEB}(app|features|entities)/` },
    },
    {
      name: 'web-features-no-app',
      comment:
        'Web imports flow app -> features -> entities -> shared; a feature never imports app.',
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
