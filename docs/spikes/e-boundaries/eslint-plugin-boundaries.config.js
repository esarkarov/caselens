import boundaries from 'eslint-plugin-boundaries';
import tseslint from 'typescript-eslint';

const types = ['contracts', 'catalog', 'agent', 'db', 'web', 'api-feature', 'api', 'e2e'];
export default [
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { boundaries },
    settings: {
      'import/resolver': { typescript: { alwaysTryTypes: true }, node: true },
      'boundaries/elements': [
        { type: 'contracts', pattern: 'packages/contracts', mode: 'folder' },
        { type: 'catalog', pattern: 'packages/catalog', mode: 'folder' },
        { type: 'agent', pattern: 'packages/agent', mode: 'folder' },
        { type: 'db', pattern: 'packages/db', mode: 'folder' },
        { type: 'web', pattern: 'apps/web', mode: 'folder' },
        {
          type: 'api-feature',
          pattern: 'apps/api/src/features/*',
          mode: 'folder',
          capture: ['feature'],
        },
        { type: 'api', pattern: 'apps/api', mode: 'folder' },
        { type: 'e2e', pattern: 'tests/e2e', mode: 'folder' },
      ],
    },
    rules: {
      'boundaries/element-types': [
        2,
        {
          default: 'disallow',
          rules: [
            { from: 'catalog', allow: ['contracts'] },
            { from: 'agent', allow: ['contracts', 'catalog'] },
            { from: 'db', allow: ['contracts'] },
            { from: 'web', allow: ['contracts', 'catalog'] },
            {
              from: ['api', 'api-feature'],
              allow: ['contracts', 'catalog', 'agent', 'db', 'api', 'api-feature'],
            },
          ],
        },
      ],
      'boundaries/external': [
        2,
        {
          default: 'allow',
          rules: [
            { from: types.filter((t) => t !== 'agent'), disallow: ['ai', '@ai-sdk/*'] },
            { from: types.filter((t) => t !== 'db'), disallow: ['drizzle-orm', 'drizzle-kit'] },
            { from: 'agent', disallow: ['fastify'] },
            { from: 'contracts', disallow: ['*'] },
            { from: 'contracts', allow: ['zod'] },
          ],
        },
      ],
      'boundaries/entry-point': [
        2,
        { default: 'disallow', rules: [{ target: types, allow: ['src/index.ts', 'index.ts'] }] },
      ],
      'boundaries/no-private': 2,
    },
  },
];
