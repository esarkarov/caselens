import { jsdomTestConfig } from '@caselens/config/vitest';
import { defineProject, mergeConfig } from 'vitest/config';

export default mergeConfig(
  jsdomTestConfig,
  defineProject({
    // Vite 8 reads the `@/*` alias from tsconfig.json `paths`; no plugin needed.
    resolve: { tsconfigPaths: true },
    test: {
      setupFiles: ['./vitest.setup.ts'],
    },
  }),
);
