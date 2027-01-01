import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { ReadingLine } from './reading-line';

const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'EX-1001', amountMinor: 1200, currency: 'USD' },
} as const;

const meta = {
  component: ReadingLine,
  args: {
    surface: {
      schemaVersion: 1,
      catalogVersion: '2026.12',
      surfaceId: 'case-view',
      rev: 1,
      root: 'root',
      elements: {
        root: { id: 'root', type: 'Stack', v: 1, props: {}, children: ['warning', 'refund'] },
        warning: {
          id: 'warning',
          type: 'Text',
          v: 1,
          props: { text: 'No photo was sent.', tone: 'warning' },
        },
        refund: {
          id: 'refund',
          type: 'ApprovalCard',
          v: 1,
          props: { title: 'Refund', rationale: 'The lid is missing.', action: REFUND },
        },
      },
      state: {},
    },
    actions: {
      surfaceRev: 1,
      offers: [
        {
          elementId: 'refund',
          ...REFUND,
          summary: 'Refund 12.00 USD on order EX-1001',
          requiredRole: null,
          blocked: null,
        },
      ],
      actions: [],
    },
    answered: new Set<string>(),
    underway: null,
    doubted: new Set<string>(),
    onShow: () => undefined,
  },
} satisfies Meta<typeof ReadingLine>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The marker leads to the warning first, then to the decision. */
export const WarningThenDecision: Story = {};
