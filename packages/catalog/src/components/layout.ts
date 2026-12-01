import { z } from 'zod';

import { defineComponent } from '../define';
import { Gap, Tone, text } from '../tokens';

export const Stack = defineComponent({
  type: 'Stack',
  version: 1,
  group: 'layout',
  description: 'Lays out its children in a column (default) or a row.',
  props: z.strictObject({
    direction: z.enum(['column', 'row']).default('column'),
    gap: Gap.default('md'),
    align: z.enum(['stretch', 'start', 'center', 'end']).default('stretch'),
    wrap: z.boolean().default(false),
  }),
  children: 'any',
  events: {},
});

export const Grid = defineComponent({
  type: 'Grid',
  version: 1,
  group: 'layout',
  description:
    'Places its children in equal-width columns, for example two options side by side. Collapses to one column on narrow screens.',
  props: z.strictObject({
    columns: z.number().int().min(1).max(4).default(2),
    gap: Gap.default('md'),
  }),
  children: 'any',
  events: {},
});

export const Card = defineComponent({
  type: 'Card',
  version: 1,
  group: 'layout',
  description: 'A bordered section with an optional title and description around its children.',
  props: z.strictObject({
    title: text(120).optional(),
    description: text(300).optional(),
    tone: Tone.default('neutral'),
  }),
  children: 'any',
  events: {},
});

export const Tabs = defineComponent({
  type: 'Tabs',
  version: 1,
  group: 'layout',
  description:
    'Shows one child at a time. tabs[i].label names children[i]; the counts must match. Switching tabs stays in the browser.',
  props: z.strictObject({
    label: text(120),
    tabs: z
      .array(z.strictObject({ label: text(60) }))
      .min(1)
      .max(8),
  }),
  children: 'any',
  events: { change: 'local' },
  checkChildren: (props, childIds) =>
    props.tabs.length === childIds.length
      ? undefined
      : `Tabs has ${String(props.tabs.length)} labels but ${String(childIds.length)} children`,
});
