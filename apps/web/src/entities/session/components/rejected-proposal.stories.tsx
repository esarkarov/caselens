import { newId, type ActionRecord } from '@caselens/contracts';
import { SurfaceRenderer, createSurfaceStore, type RendererHost } from '@caselens/renderer';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import {
  StoredRejectionsContext,
  caseViewRegistry,
  type StoredRejections,
} from './rejected-proposal';
import { DoubtedRepliesContext } from './reply-warning';

const SUMMARY = 'Refund 12.00 USD on order EX-1001';
const REASON = 'The photo shows a lid in the box.';
const WORDS = `Proposal rejected by Example Lead on 11 December 2026, 09:05 UTC: ${SUMMARY}. Reason: ${REASON}`;

const RECORD: ActionRecord = {
  id: newId('actionRecord'),
  sessionId: newId('session'),
  elementId: 'refund',
  actionId: 'issueRefund',
  args: { orderId: 'EX-1001', amountMinor: 1200, currency: 'USD' },
  status: 'rejected',
  summary: SUMMARY,
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Example Lead' },
  createdAt: '2026-12-11T09:05:00.000Z',
  executedAt: null,
  denialReason: null,
  decisionReason: REASON,
  approval: null,
};

const HOST: RendererHost = {
  dispatch: () => undefined,
  loadDatasetPage: () => Promise.reject(new Error('This view has no dataset')),
  resolvePolicyClause: () => Promise.resolve(null),
  describeAction: () => Promise.resolve(null),
  allowedLinkHosts: new Set(),
  onUnsupported: () => undefined,
};

const STORE = createSurfaceStore({
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 1,
  root: 'root',
  elements: {
    root: { id: 'root', type: 'Stack', children: ['title', 'refund'] },
    title: { id: 'title', type: 'Heading', props: { text: 'Teapot arrived without its lid' } },
    refund: { id: 'refund', type: 'Text', props: { text: WORDS } },
  },
  state: {},
});

const NONE: ReadonlySet<string> = new Set();
const DOUBTED: ReadonlySet<string> = new Set(['refund']);

interface Shown {
  readonly records: StoredRejections['records'];
  readonly loading: boolean;
  readonly doubted: boolean;
}

const meta = {
  args: { records: [RECORD], loading: false, doubted: false },
  render: ({ records, loading, doubted }) => (
    <StoredRejectionsContext value={{ records, loading, awaitsNextRun: () => true }}>
      <DoubtedRepliesContext value={doubted ? DOUBTED : NONE}>
        <SurfaceRenderer store={STORE} host={HOST} registry={caseViewRegistry} />
      </DoubtedRepliesContext>
    </StoredRejectionsContext>
  ),
} satisfies Meta<Shown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RejectedByAPerson: Story = {};

/** The reply in the view is older than the decision. */
export const WithReplyWarning: Story = { args: { doubted: true } };

export const Loading: Story = { args: { records: [], loading: true } };

/** The same words from an agent prove nothing without the stored record. */
export const RecordNotRead: Story = { args: { records: [] } };
