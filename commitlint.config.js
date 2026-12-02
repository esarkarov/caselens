export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 72],
    'scope-enum': [
      1,
      'always',
      [
        'agent',
        'api',
        'boundaries',
        'catalog',
        'config',
        'contracts',
        'db',
        'deps',
        'deps-dev',
        'e2e',
        'evals',
        'fixtures',
        'renderer',
        'web',
      ],
    ],
    'body-max-line-length': [0],
    'footer-max-line-length': [0],
  },
};
