import type { ViteUserConfig } from 'vitest/config';

const coverage = {
  provider: 'v8' as const,
  reportsDirectory: 'coverage',
  include: ['src/**'],
};

export const nodeTestConfig = {
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage,
  },
} satisfies ViteUserConfig;

export const jsdomTestConfig = {
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage,
  },
} satisfies ViteUserConfig;
