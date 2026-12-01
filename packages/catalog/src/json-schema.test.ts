import { Surface, SurfacePatch } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { COMPONENTS, CATALOG_VERSION } from './catalog';
import { toModelJsonSchema } from './validate';

const snapshot = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const kebab = (type: string) => type.replaceAll(/(?<=[a-z])(?=[A-Z])/g, '-').toLowerCase();

describe(`JSON Schema snapshots for catalog ${CATALOG_VERSION}`, () => {
  it.each(COMPONENTS.map((def) => [`${def.type}@${String(def.version)}`, def] as const))(
    '%s',
    async (_key, def) => {
      const contract = {
        type: def.type,
        version: def.version,
        group: def.group,
        description: def.description,
        children: def.children,
        events: def.events,
        props: toModelJsonSchema(def.props),
      };
      await expect(snapshot(contract)).toMatchFileSnapshot(
        `./__snapshots__/components/${kebab(def.type)}.v${String(def.version)}.json`,
      );
    },
  );

  it('surface and patch envelopes', async () => {
    await expect(snapshot(toModelJsonSchema(Surface))).toMatchFileSnapshot(
      './__snapshots__/envelope/surface.json',
    );
    await expect(snapshot(toModelJsonSchema(SurfacePatch))).toMatchFileSnapshot(
      './__snapshots__/envelope/surface-patch.json',
    );
  });
});
