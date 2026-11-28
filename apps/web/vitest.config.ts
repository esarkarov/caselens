import { jsdomTestConfig } from '@caselens/config/vitest';
import { defineProject, mergeConfig } from 'vitest/config';

export default mergeConfig(
  jsdomTestConfig,
  defineProject({
    test: {
      setupFiles: ['./vitest.setup.ts'],
    },
  }),
);
