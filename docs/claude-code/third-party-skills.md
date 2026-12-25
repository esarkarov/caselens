# Third-party skills

Reviewed, minimal copies of rules text from public repositories, under `.claude/skills/`. Reviewed on 2026-12-03.

## Rules

- No installer, `npx` or marketplace. Each file is fetched from the raw URL of a full commit SHA.
- Text only. A candidate with executable scripts, instructions to fetch at run time, dynamic-context shell syntax, hooks or MCP configuration, install, secret or bypass instructions, invisible characters or an unclear license is rejected, or the part is removed and listed.
- Every vendored skill is manual (`disable-model-invocation: true`): it adds nothing to a session until a CaseLens skill points to it or a person types its name.
- Records of this repository win. The conflicts are listed under `CaseLens overrides` in the skill that points to each copy.
- Prettier skips these folders, so their hashes stay true. `tests/repo/src/claude-skills.test.ts` checks the files against this page.
- The set is capped at five. Adding one is an owner decision.

## How to re-review

Updates are manual; nothing tracks upstream.

1. Pick a new full commit SHA and fetch the files listed below, and any new ones you consider, into an empty folder outside the repository. This reads untrusted text: don’t run anything from it.
2. Read the difference from the recorded commit. Check for the rejection reasons above, including invisible characters.
3. Copy only what was approved, repeat the local edits, run Gitleaks on the result.
4. Update the commit, date, edits and both hashes here, and run `pnpm test`.

## Vendored

### fastify-best-practices

- Source: <https://github.com/mcollina/skills/tree/c75d70dbfbe991d8cec42aeda0b64ff14fbb9ac7/skills/fastify>
- Commit: `c75d70dbfbe991d8cec42aeda0b64ff14fbb9ac7`
- License: MIT (`LICENSE`, Copyright (c) 2026 Matteo Collina).
- Reviewed: 2026-12-03
- Read through: `fastify-api-design`
- Local edits:
  - Three rule files: plugins, hooks, decorators.
  - `SKILL.md`: replaced by a short index of those files.
  - `plugins.md`: autoload and `node:test` sections removed. `hooks.md`: the example that opened a transaction in a hook, and request-body logging, removed. `decorators.md`: the reply-helper section and an environment read removed.

| File                                         | SHA-256 here                                                       | SHA-256 upstream                                                   |
| -------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `fastify-best-practices/SKILL.md`            | `e2a6b85fe5f8ea3bfaf69c82ab4beb545d20eca17a6cd1ce233deee123fafc90` | `d1d90340de01fe4b13aadcc868e69a15f98bf03d1dd881bacbb4762b93e93733` |
| `fastify-best-practices/rules/plugins.md`    | `ea42d11606e5f851fd5193e8cfa7506372ef36a7f4a0956ab277b57d4d3aa646` | `03c2c5b857321a6d826ee06010894c08d975278ea62aa4b6d9cfda82839e82fc` |
| `fastify-best-practices/rules/hooks.md`      | `1f41b2b8285a7a97b60f63fb587be92538eeeda5283f72e0cbc17dac1b6c8700` | `79da189de22300ecf123c9ed06f81f86658bc1d961a0bcd289e31b11bc7918d2` |
| `fastify-best-practices/rules/decorators.md` | `3798e8469ef38b24e4a00d594a631b2d5efae835a524aec5268792a1a060dedf` | `ffc34ee62a047b64db064993510d0ef5dbe8201b3f3c925bfcab17e04da615d9` |
| `fastify-best-practices/LICENSE`             | `55b21f8286eae11ad53f43c3e3ae5bc2797efbfda786087fb547b9a54655947e` | same                                                               |

### postgres-best-practices

- Source: <https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7/skills/supabase-postgres-best-practices>
- Commit: `c9be0e931b7930f7d02126d04774d904c381e7d7`
- License: MIT (`LICENSE`, Copyright (c) 2026 Supabase).
- Reviewed: 2026-12-03
- Read through: `database-design`
- Local edits:
  - Renamed from `supabase-postgres-best-practices`.
  - Fourteen references on indexes, access patterns, locking and query plans; security, row-level security, schema-type and queue references left out.
  - `SKILL.md`: replaced by a short index of those files. References are unchanged.

| File                                                               | SHA-256 here                                                       | SHA-256 upstream                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `postgres-best-practices/SKILL.md`                                 | `c7e0b90080cad242909d5c240646b1793ea53c3d4a04664d361a8990f8bc222f` | `ad65e776f45e761bafc609d3f506c77c1032225aa65e0c4c02f241b8071e5855` |
| `postgres-best-practices/references/query-composite-indexes.md`    | `73e42424e671f0266e74fdb220db3196790f69fb43e2b19c7b9483eb4971b554` | same                                                               |
| `postgres-best-practices/references/query-covering-indexes.md`     | `daf2a7f0477fb7357b62b5fb5b185b1995a77a186347e45cb780e25e7a7589b6` | same                                                               |
| `postgres-best-practices/references/query-index-types.md`          | `472a74f22c2df203bd0154999b3a5a0187cca2ab3d9a3978e305bb7c32f1a282` | same                                                               |
| `postgres-best-practices/references/query-missing-indexes.md`      | `91ad8b0ff4365704b4830a7f077c6f140f7140fd5d3ce5cd0b92b160cf9e25f1` | same                                                               |
| `postgres-best-practices/references/query-partial-indexes.md`      | `6448982bc8558c6555284958edc331b29239c6a0130e6b4501dd6d4da607a6dd` | same                                                               |
| `postgres-best-practices/references/data-batch-inserts.md`         | `531933b82d6a622d0fae29e0ea80be6fe5d78655adf2804c271ea84a1930de37` | same                                                               |
| `postgres-best-practices/references/data-n-plus-one.md`            | `21a44905e5b16a42741892ec34bb1bfef124d049b140a76934a9acd0f46f5fc2` | same                                                               |
| `postgres-best-practices/references/data-pagination.md`            | `73c9fa10a3d439bedea0e11b640bd25bf30dd50f0d9006cf85baf7c3151543fa` | same                                                               |
| `postgres-best-practices/references/data-upsert.md`                | `2612af83b20a2701dde30ef1f8d7efd26b7e9eef84717226b8f038a2d2150ff7` | same                                                               |
| `postgres-best-practices/references/lock-advisory.md`              | `c88d259dbf81c3771438f59a165f7eab8acd09999dd370bdf807521c73f35aab` | same                                                               |
| `postgres-best-practices/references/lock-deadlock-prevention.md`   | `09aee46f51d7178c8e55fe056cd5a94a64ba2c122fe418e6900cd99f297b2347` | same                                                               |
| `postgres-best-practices/references/lock-short-transactions.md`    | `5aa7f61095916986d39644b446cdbcd2bacca7ef698a3bb50b3f82dd60207602` | same                                                               |
| `postgres-best-practices/references/monitor-explain-analyze.md`    | `4cb67ffbf8e57f2e5b380b0beb4242528b513723ce314a2c2ffcf083bd4203d7` | same                                                               |
| `postgres-best-practices/references/schema-foreign-key-indexes.md` | `7587713d12a65a212365459b3d39e4717d8a79e4073b10bd62f1054d8192c0dd` | same                                                               |
| `postgres-best-practices/LICENSE`                                  | `b65e575eb4f04a13c187d64e958321298e2ab84d67aa8428819f362056ba292c` | same                                                               |

## Removed

- 2026-12-25, by the owner's decision: `vercel-react-best-practices`, `vercel-composition-patterns` and `web-design-guidelines`, from `vercel-labs/agent-skills` at commit `5a37a6329fbad3666c3207392a6a7c0110e92efb`; the last one held `command.md` of `vercel-labs/web-interface-guidelines` at commit `434b7f91364665f2f733b310ec54809bf8f37937`. All were reviewed on 2026-12-03 under MIT. Their file hashes are in the git history of this page.

## Reviewed and not taken

Files read on 2026-12-03 at the commits named on this page and left out. Of `vercel-labs/agent-skills` `README.md` only the license section was relied on. Files not listed on this page were not reviewed.

| Repository                             | File                                                                                 | SHA-256                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `mcollina/skills`                      | `skills/fastify/rules/error-handling.md`                                             | `b54cd93c36fe7626f496c6e70ba1b67389e096c8574398cb5b538d4b2579a133` |
| `mcollina/skills`                      | `skills/fastify/rules/logging.md`                                                    | `cf79847834da476af7f169e73eabb78ad1809112de8e1650d25714d6f1cb172c` |
| `mcollina/skills`                      | `skills/fastify/rules/routes.md`                                                     | `c8f3a17b4f85e2080222cf9822015e41b02455c55b51cdb337de2137fac1fefb` |
| `mcollina/skills`                      | `skills/fastify/rules/serialization.md`                                              | `61c34b89811993d043a6064eb1dfe39c1e8560f3cad36745d37f0f3fd9952149` |
| `mcollina/skills`                      | `skills/fastify/tile.json`                                                           | `f400e91da712b3522b65f50db35415e8eea6d889abf5339230cdee8a0beb04fb` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/lock-skip-locked.md`             | `6c45077f430f29cd9cd8f448c94d578e827e7bd023fcdaf717a756acb116fa4b` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/schema-constraints.md`           | `90e8efda3e9e81095e642911ad4aae2809d160f29414338fa997253238f510f8` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/schema-data-types.md`            | `e01b58c14c7f3f65d8ead580b9a4fcf70b83baaab0f9a5f83c569c9fd113e8c8` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/schema-lowercase-identifiers.md` | `4bc80f70865f2390872591f326c8a6be6456a0aeb5a7e5a2475d7cd9d43059ab` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/schema-partitioning.md`          | `541e13fbeaf4bb1485c9059d4c9417dbdb766cf16f4237cd63a04ada7ec45b90` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/schema-primary-keys.md`          | `3c8beabef82066f9a0838b926da0885117fd2d9a263aaf84cb5ca9e5f0d400e9` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/security-privileges.md`          | `095909274a4fb43df785d7144cf674eeb40284d2d45628f14af4108737b93663` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/security-rls-basics.md`          | `e04dd1a3a382aafdaaa73fe9f7976352acdde6e90c2a2470d281b94d4f44b096` |
| `supabase/agent-skills`                | `skills/supabase-postgres-best-practices/references/security-rls-performance.md`     | `2e1faeca7d5746e246b1c78f9492fe2a9cfa41c4d7fa1e23c402d58fa18ea014` |
| `vercel-labs/agent-skills`             | `README.md`                                                                          | `9429e781e3fb2f005e619b96fe18cdc59f8db38b619a4c98f0c46c86357e56a0` |
| `vercel-labs/agent-skills`             | `skills/composition-patterns/metadata.json`                                          | `49262ed5cb4186f31ee980cf8d990be0170c51efed4908d0464a1cff9905bd05` |
| `vercel-labs/agent-skills`             | `skills/composition-patterns/rules/_sections.md`                                     | `a174213b87e6911e2b766995a2cbaf8d1534057076e82fb79fe3f0ecb38047df` |
| `vercel-labs/agent-skills`             | `skills/composition-patterns/rules/_template.md`                                     | `587f7d16b0660eb61fee4a4d3d7df2b3077d6835de170602c7d6e60bee559131` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/README.md`                                              | `9eafb2123d3b8b2aef41fba0db2648a3f4f49996f8c7c8bb2c86263befd8b48a` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/_sections.md`                                     | `01c59969e4e867f0708c8f8ef9c6d87fab9a07d0586244f429ff84013db8a115` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/async-dependencies.md`                            | `16ef469f877e30c6b8e1e1b4bc3e527312fa3c6318cb785a4eca186ea236131a` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/async-suspense-boundaries.md`                     | `de05fedac2eb7ae563b887b5a424464ec3dfaf84e5b7797467ebe2a796ac8afc` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/bundle-barrel-imports.md`                         | `e648f6d54525f07a691357040ca5bff6ea3424788a91ff63812adb29622a671b` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/client-event-listeners.md`                        | `242a873349febc1ce685e85617994784dbab92c2eaa68aed7fed5a83e7680e93` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/client-swr-dedup.md`                              | `644652c39c6cc00de8d1c77a7273612e868dc3f7edda30764164c12ec0f764a3` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/rendering-hydration-no-flicker.md`                | `dc7ab358c67c177bca6e6f360fbc935ebe4efa928c0ba3ebd3f9f3d9e2000ca3` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/rendering-script-defer-async.md`                  | `4cea07b7875ba7fc2c7465ff23b63a2bb334f90aaf2d9293d38d67b05fdb32ab` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/rendering-svg-precision.md`                       | `ed468533f6e95f622859c884b122cf21f9f593ed6bb3d500a54de4b9f9bcb9fb` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/rendering-usetransition-loading.md`               | `3a1249c3f13026b6f54ab5712c388df219d6af01b12aa542749acd99a46f4bc1` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/server-auth-actions.md`                           | `a2ca8aa102839251c7971ec784560fab943c20b36fe6f80365d4110c13260c23` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/server-cache-react.md`                            | `fddeea6c870bb3da4134b61d54b7d09b83d2603f929b7547cd3dc1dc269edd5c` |
| `vercel-labs/agent-skills`             | `skills/react-best-practices/rules/server-parallel-fetching.md`                      | `569a2e9fc04f9606686cd75c5894ef8781b502786a7fffe241396846c7733472` |
| `vercel-labs/web-interface-guidelines` | `command.md`                                                                         | `d246b026f4f29b5823a9cc857f9edf3d2507002e055e32040cadeaf3b38e0234` |

## Rejected candidates

| Candidate                                                                | Commit                                                                                                                             | Reason                                                                                  |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `mcollina/skills`: `node`, `typescript-magician`                         | `c75d70dbfbe991d8cec42aeda0b64ff14fbb9ac7`                                                                                         | Assume type stripping and `node:test`; type-level emphasis against our TypeScript rules |
| `nearform/skills`                                                        | `cdbc96a99b0af93d26959cb0e51247c5cfdc1337`                                                                                         | Depend on other skills and tell the user to install plugins                             |
| `antfu/skills`: Vitest                                                   | `0ecc25a6dcc805074133f7315fb6965450c70990`                                                                                         | Written for a newer prerelease than the pinned Vitest                                   |
| `addyosmani/web-quality-skills`                                          | `afa8da942115f2961fdbfa80807ea0b232ff6c00`                                                                                         | Global install and `npx` steps                                                          |
| `anthropics/skills`: `webapp-testing`, `frontend-design`                 | `6e83444ffacecd38b93d1be8381967de84a427f6`                                                                                         | Python scripts; a visual style under a different license                                |
| `microsoft/playwright-cli`                                               | `bca79d3697a752a0b7fbfaeb09bcff18b9dab0a2`                                                                                         | Grants `npx` through `allowed-tools` and installs                                       |
| `vercel-labs/next-skills`                                                | `c522619e45aa3492fd2bfc916b308b275eff7798`                                                                                         | A stub that points to an installer                                                      |
| `vercel/next.js`: `next-performance`, `next-bundle-optimizer`            | `822a20a8b16a1f36d78f89c6039a8732c063390a`                                                                                         | `npx skills add`; the other skills there were not read                                  |
| `ai` 7.0.183: bundled `ai-sdk` skill                                     | package version                                                                                                                    | Installs and fetches over the network                                                   |
| `TanStack/query`, `drizzle-team/drizzle-orm`, `tailwindlabs/tailwindcss` | `72bd5125b12707d4d1061ec06c66fb4576f2e08e`, `3bcb6a27ec1f4f1602aeeb0af2f5aec61010d72d`, `f95406ebb8d9c53d377e0ebb5467c318704c93cf` | No skill for users of the library                                                       |
| `colinhacks/zod`, `vitest-dev/vitest`                                    | `9758cb66f47e82328f80ca59974dad0707f9ed48`, `fe3a7b275625b7eac1916274726d0a8f3ca98095`                                             | Skills for maintainers only                                                             |
