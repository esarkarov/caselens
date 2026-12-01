import { PolicyClauseId } from '@caselens/contracts';
import { z } from 'zod';

import { defineComponent } from '../define';
import { DisplayValue, Tone, text } from '../tokens';

export const Heading = defineComponent({
  type: 'Heading',
  version: 1,
  group: 'content',
  description: 'A section heading. Plain text. Level 2 is the top level inside a surface.',
  props: z.strictObject({
    text: text(200),
    level: z.number().int().min(2).max(4).default(2),
  }),
  children: 'none',
  events: {},
});

export const Text = defineComponent({
  type: 'Text',
  version: 1,
  group: 'content',
  description: 'A paragraph of plain text. Never HTML or markdown.',
  props: z.strictObject({
    text: text(2000),
    tone: z.enum(['default', 'muted', 'success', 'warning', 'danger']).default('default'),
    size: z.enum(['sm', 'md']).default('md'),
  }),
  children: 'none',
  events: {},
});

export const Badge = defineComponent({
  type: 'Badge',
  version: 1,
  group: 'content',
  description: 'A short status label. The label must carry the meaning; tone only reinforces it.',
  props: z.strictObject({
    label: text(40),
    tone: Tone.default('neutral'),
  }),
  children: 'none',
  events: {},
});

export const KeyValueList = defineComponent({
  type: 'KeyValueList',
  version: 1,
  group: 'content',
  description:
    'Labelled facts. Each value is typed: text, number, money (integer minor units plus currency), date, datetime or link.',
  props: z.strictObject({
    title: text(120).optional(),
    items: z
      .array(z.strictObject({ label: text(80), value: DisplayValue }))
      .min(1)
      .max(30),
  }),
  children: 'none',
  events: {},
});

export const PolicyCitation = defineComponent({
  type: 'PolicyCitation',
  version: 1,
  group: 'content',
  description:
    'Cites one policy clause by id. The clause title and text are loaded from the server, never written by you. Optionally say how it applies.',
  props: z.strictObject({
    clauseId: PolicyClauseId,
    note: text(300).optional(),
  }),
  children: 'none',
  events: {},
});
