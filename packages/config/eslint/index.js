import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import queryPlugin from '@tanstack/eslint-plugin-query';
import prettierConfig from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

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

const WEB_DEEP_RELATIVE_MESSAGE =
  'Use the @/ alias for imports that leave the current folder (docs/frontend-architecture.md). Relative imports stay within ./ or one level up.';

/** @type {import("eslint").Linter.RulesRecord} */
export const envAccessRules = {
  'no-restricted-syntax': [
    'error',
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
      selector:
        "VariableDeclarator[init.name='process'] > ObjectPattern > Property[key.name='env']",
      message: ENV_MESSAGE,
    },
  ],
  'no-restricted-imports': ['error', { paths: ENV_RESTRICTED_IMPORT_PATHS }],
};

export const IGNORES = [
  '**/node_modules/**',
  '**/dist/**',
  '**/.next/**',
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
      // Flat config replaces rule options rather than merging them, so this block repeats
      // the env-access paths. No ENV_ACCESS_ALLOWED_FILES entry lives under apps/web/src.
      name: 'caselens/web-imports',
      files: ['apps/web/src/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: ENV_RESTRICTED_IMPORT_PATHS,
            patterns: [{ group: ['../../*'], message: WEB_DEEP_RELATIVE_MESSAGE }],
          },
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
