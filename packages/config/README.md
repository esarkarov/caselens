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

The Vitest presets bound each package's workers to a quarter of the cores, at least 3 (`maxWorkers`), because Turborepo runs every package's unit tests at once; Vitest's default of all cores but one per package overloaded the machine until tests hit their time limits (backlog B67). `tests/repo` fails when a package's unit config does not use a preset. `eslint/web-layered-slices.json` names the web folders with the layers of ADR 0016; `.dependency-cruiser.cjs` and `tests/repo` read it too. The ESLint block `caselens/web-proxy` keeps the web's Next.js proxy to headers and the nonce (P7-S4).
