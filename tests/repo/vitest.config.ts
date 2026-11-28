import { nodeTestConfig } from '@caselens/config/vitest';
import { defineProject, mergeConfig } from 'vitest/config';

export default mergeConfig(
  nodeTestConfig,
  defineProject({
    test: {
      testTimeout: 120_000,
      hookTimeout: 120_000,
    },
  }),
);
