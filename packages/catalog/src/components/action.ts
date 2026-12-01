import { ActionRef } from '@caselens/contracts';
import { z } from 'zod';

import { defineComponent } from '../define';
import { text } from '../tokens';

export const ApprovalCard = defineComponent({
  type: 'ApprovalCard',
  version: 1,
  group: 'action',
  description:
    'Proposes exactly one catalogued action for a person to approve or reject. The effect summary shown to the user is written by the server, not by you. Approving never runs anything in the browser.',
  props: z.strictObject({
    title: text(120),
    rationale: text(600),
    action: ActionRef,
  }),
  children: 'none',
  events: { approve: 'action', reject: 'agent' },
});

export const DraftEditor = defineComponent({
  type: 'DraftEditor',
  version: 1,
  group: 'action',
  description:
    'A reply or note draft. The text shown is action.args.body, so what the user sends is what they read. Edits go back to you as a revision; sending goes to the server for approval.',
  props: z.strictObject({
    title: text(120),
    channel: z.enum(['email', 'chat', 'note']).default('email'),
    action: z.strictObject({
      actionId: z.enum(['sendReply', 'addNote']),
      args: z.strictObject({ body: text(4000) }),
    }),
  }),
  children: 'none',
  events: { send: 'action', revise: 'agent' },
});
