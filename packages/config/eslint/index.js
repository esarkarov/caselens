import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import queryPlugin from '@tanstack/eslint-plugin-query';
import prettierConfig from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import webLayeredSlices from './web-layered-slices.json' with { type: 'json' };

const ENV_MESSAGE =
  'Environment variables may only be read in apps/api/src/platform/config (ADR 0002). Inject configuration instead.';

/**
 * Files allowed to read environment variables. Tooling config files are evaluated by
 * build tools at startup, not by product runtime code (ADR 0002, "env exception path").
 */
export const ENV_ACCESS_ALLOWED_FILES = [
  'apps/api/src/platform/config/**',
  'apps/web/next.config.ts',
  'tests/e2e/playwright.config.ts',
  '.husky/install.mjs',
];

const ENV_RESTRICTED_IMPORT_PATHS = [
  { name: 'process', message: ENV_MESSAGE },
  { name: 'node:process', message: ENV_MESSAGE },
];

const PROXY_MESSAGE =
  'The Next.js proxy sets headers and the CSP nonce only: no data, cookies, redirect, rewrite or body of its own (ADR 0009, amendment of 2026-12-22).';

const WEB_DEEP_RELATIVE_MESSAGE =
  'Use the @/ alias for imports that leave the current folder (docs/frontend-architecture.md). Relative imports stay within ./ or one level up.';

const WEB_API_QUERY_MESSAGE =
  'api/ uses queryOptions, infiniteQueryOptions and types of TanStack Query; a query or mutation hook goes in hooks/ (ADR 0016).';

const WEB_REQUEST_MESSAGE =
  'A hook, component or service sends no request itself: the request function goes in api/ (ADR 0016).';

const WEB_REQUEST_LIMIT = {
  group: ['@/shared/api-client'],
  importNames: ['apiFetch', 'apiGet', 'apiSend'],
  message: WEB_REQUEST_MESSAGE,
};

const WEB_SERVER_SHAPE_MESSAGE =
  'Only api/, mappers/, repositories/ and testing/ of a layered feature know the shape of the server; use the models of the feature.';

/** A story follows the rules of a test file. */
const WEB_TEST_FILES = ['**/*.{test,stories}.{ts,tsx}'];

/**
 * Flat config replaces rule options rather than merging them, so every web block takes its import
 * limits from here: they repeat the env-access paths and the limit on relative imports.
 * @param {...object} patterns more limits for one block
 * @returns {import("eslint").Linter.RulesRecord}
 */
const webImportLimits = (...patterns) => ({
  'no-restricted-imports': [
    'error',
    {
      paths: ENV_RESTRICTED_IMPORT_PATHS,
      patterns: [{ group: ['../../*'], message: WEB_DEEP_RELATIVE_MESSAGE }, ...patterns],
    },
  ],
});

const ENV_RESTRICTED_SYNTAX = [
  {
    selector: "MemberExpression[object.name='process'][property.name='env']",
    message: ENV_MESSAGE,
  },
  {
    selector: "MemberExpression[object.name='process'][property.value='env']",
    message: ENV_MESSAGE,
  },
  {
    selector: "MemberExpression[object.property.name='process'][property.name='env']",
    message: ENV_MESSAGE,
  },
  {
    selector: "MemberExpression[object.type='MetaProperty'][property.name='env']",
    message: ENV_MESSAGE,
  },
  {
    selector: "VariableDeclarator[init.name='process'] > ObjectPattern > Property[key.name='env']",
    message: ENV_MESSAGE,
  },
];

/** @type {import("eslint").Linter.RulesRecord} */
export const envAccessRules = {
  'no-restricted-syntax': ['error', ...ENV_RESTRICTED_SYNTAX],
  'no-restricted-imports': ['error', { paths: ENV_RESTRICTED_IMPORT_PATHS }],
};

export const IGNORES = [
  '**/node_modules/**',
  '**/dist/**',
  '**/.next/**',
  '**/storybook-static/**',
  '**/coverage/**',
  '**/.turbo/**',
  '**/playwright-report/**',
  '**/test-results/**',
  '**/next-env.d.ts',
  'docs/spikes/**',
];

/**
 * Stand-alone config that runs only the env-access rule; used by scripts/check-boundaries.mjs.
 * @returns {import("eslint").Linter.Config[]}
 */
export function createEnvAccessConfig() {
  return [
    { name: 'caselens/ignores', ignores: IGNORES },
    {
      name: 'caselens/env-access',
      files: ['**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
      ignores: ENV_ACCESS_ALLOWED_FILES,
      languageOptions: { parser: tseslint.parser },
      linterOptions: { reportUnusedDisableDirectives: 'off' },
      rules: envAccessRules,
    },
  ];
}

/**
 * @param {{ rootDir: string }} options absolute path of the repository root
 * @returns {import("eslint").Linter.Config[]}
 */
export function createRepoConfig({ rootDir }) {
  return [
    { name: 'caselens/ignores', ignores: IGNORES },
    js.configs.recommended,
    ...tseslint.configs.strictTypeChecked,
    {
      name: 'caselens/typescript',
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir: rootDir },
      },
      linterOptions: { reportUnusedDisableDirectives: 'error' },
      rules: {
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-import-type-side-effects': 'error',
        '@typescript-eslint/consistent-type-exports': 'error',
        '@typescript-eslint/prefer-readonly': 'error',
        '@typescript-eslint/return-await': ['error', 'error-handling-correctness-only'],
        '@typescript-eslint/switch-exhaustiveness-check': 'error',
        'no-console': 'error',
      },
    },
    {
      ...tseslint.configs.disableTypeChecked,
      name: 'caselens/javascript-untyped',
      files: ['**/*.{js,mjs,cjs}'],
    },
    {
      name: 'caselens/javascript-globals',
      files: ['**/*.{js,mjs,cjs}'],
      languageOptions: { globals: globals.node },
    },
    {
      name: 'caselens/env-access',
      files: ['**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
      ignores: ENV_ACCESS_ALLOWED_FILES,
      rules: envAccessRules,
    },
    {
      name: 'caselens/react',
      files: ['apps/web/**/*.{ts,tsx}', 'packages/renderer/**/*.{ts,tsx}'],
      ...reactHooks.configs.flat.recommended,
      languageOptions: { globals: globals.browser },
    },
    {
      // No ENV_ACCESS_ALLOWED_FILES entry lives under apps/web/src.
      name: 'caselens/web-imports',
      files: ['apps/web/src/**/*.{ts,tsx}'],
      rules: webImportLimits(),
    },
    {
      name: 'caselens/web-api-folder',
      files: ['apps/web/src/{features,entities}/**/api/**/*.{ts,tsx}'],
      ignores: WEB_TEST_FILES,
      rules: webImportLimits({
        group: ['@tanstack/*'],
        allowImportNames: ['queryOptions', 'infiniteQueryOptions'],
        allowTypeImports: true,
        message: WEB_API_QUERY_MESSAGE,
      }),
    },
    {
      name: 'caselens/web-hooks-and-components',
      files: [
        'apps/web/src/{features,entities}/**/{hooks,ui,services,mappers,repositories}/**/*.{ts,tsx}',
      ],
      ignores: WEB_TEST_FILES,
      rules: webImportLimits(WEB_REQUEST_LIMIT),
    },
    // Each layered folder names the contract types that only its data layer may know.
    ...Object.entries(webLayeredSlices).map(([slice, serverShapes]) => ({
      name: `caselens/web-layered-features:${slice}`,
      files: [`apps/web/src/${slice}/{constants,hooks,models,ui,utils}/**/*.{ts,tsx}`],
      ignores: WEB_TEST_FILES,
      rules: webImportLimits(WEB_REQUEST_LIMIT, {
        group: ['@caselens/contracts'],
        importNames: serverShapes,
        message: WEB_SERVER_SHAPE_MESSAGE,
      }),
    })),
    {
      // Repeats the env-access selectors, which this block's `no-restricted-syntax` replaces.
      name: 'caselens/web-proxy',
      files: ['apps/web/src/proxy.ts', 'apps/web/src/content-security-policy.ts'],
      rules: {
        'no-restricted-properties': [
          'error',
          ...['redirect', 'rewrite', 'json'].flatMap((property) =>
            ['NextResponse', 'Response'].map((object) => ({
              object,
              property,
              message: PROXY_MESSAGE,
            })),
          ),
        ],
        'no-restricted-globals': ['error', { name: 'fetch', message: PROXY_MESSAGE }],
        'no-restricted-syntax': [
          'error',
          ...ENV_RESTRICTED_SYNTAX,
          { selector: "MemberExpression[property.name='cookies']", message: PROXY_MESSAGE },
          { selector: "NewExpression[callee.name='NextResponse']", message: PROXY_MESSAGE },
          { selector: "NewExpression[callee.name='Response']", message: PROXY_MESSAGE },
        ],
      },
    },
    {
      name: 'caselens/next',
      files: ['apps/web/**/*.{ts,tsx}'],
      plugins: { '@next/next': nextPlugin },
      rules: {
        ...nextPlugin.configs.recommended.rules,
        ...nextPlugin.configs['core-web-vitals'].rules,
        '@next/next/no-html-link-for-pages': 'off',
      },
    },
    ...queryPlugin.configs['flat/recommended'].map((config) => ({
      ...config,
      name: 'caselens/tanstack-query',
      files: ['apps/web/**/*.{ts,tsx}'],
    })),
    {
      name: 'caselens/scripts',
      files: ['scripts/**', 'docs/**', '.husky/**'],
      rules: { 'no-console': 'off' },
    },
    prettierConfig,
  ];
}
