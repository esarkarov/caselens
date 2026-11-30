import { nodeTestConfig } from '@caselens/config/vitest';
import { configDefaults, defineProject, mergeConfig } from 'vitest/config';

export default mergeConfig(
  nodeTestConfig,
  defineProject({
    test: { exclude: [...configDefaults.exclude, 'src/**/*.int.test.ts'] },
  }),
);
