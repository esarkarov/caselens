# @caselens/config

Shared tooling presets. No runtime code.

| Export                                         | Consumer                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| `@caselens/config/tsconfig/base.json`          | framework-free libraries (`contracts`, `catalog`, `agent`, `db`, `fixtures`, `evals`) |
| `@caselens/config/tsconfig/node.json`          | Node services and tooling (`apps/api`, `tests/*`)                                     |
| `@caselens/config/tsconfig/react-library.json` | React libraries (`renderer`)                                                          |
| `@caselens/config/tsconfig/nextjs.json`        | `apps/web`                                                                            |
| `@caselens/config/eslint`                      | root `eslint.config.js` (`createRepoConfig`, `envAccessRules`)                        |
| `@caselens/config/prettier`                    | root `prettier.config.js`                                                             |
| `@caselens/config/vitest`                      | per-package `vitest.config.ts` (`nodeTestConfig`, `jsdomTestConfig`)                  |
