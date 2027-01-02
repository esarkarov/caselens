import { newId, type ActionRecord, type ActionStatus } from '@caselens/contracts';
import { createSurfaceStore, type RendererHost } from '@caselens/renderer';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import type { OfferBlock } from '../models/command-outcome';
import { refusalOf } from '../utils/offer-refusal';
import { CaseView } from './case-view';

const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'EX-1001', amountMinor: 1200, currency: 'USD' },
} as const;
const SUMMARY = 'Refund 12.00 USD on order EX-1001';

const requested = (status: ActionStatus): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId: newId('session'),
  elementId: 'refund',
  ...REFUND,
  status,
  summary: SUMMARY,
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Example Agent' },
  createdAt: '2026-12-01T09:30:00.000Z',
  executedAt: status === 'executed' ? '2026-12-01T09:31:00.000Z' : null,
  denialReason: null,
  decisionReason: null,
  approval: null,
});

/** The host answers in the words of the page, from an offer and the requests on record. */
function hostWith(blocked: OfferBlock | null, requests: readonly ActionRecord[] = []) {
  const unavailable = refusalOf({ ...REFUND, summary: SUMMARY, blocked }, requests);
  return {
    dispatch: () => undefined,
    loadDatasetPage: () => Promise.reject(new Error('This view has no dataset')),
    resolvePolicyClause: () => Promise.resolve(null),
    describeAction: () => Promise.resolve(unavailable === null ? SUMMARY : { unavailable }),
    allowedLinkHosts: new Set<string>(),
    onUnsupported: () => undefined,
  } satisfies RendererHost;
}

const meta = {
  component: CaseView,
  args: {
    run: null,
    author: 'agent',
    published: true,
    origin: 'agent',
    store: createSurfaceStore({
      schemaVersion: 1,
      catalogVersion: '2026.12',
      surfaceId: 'case-view',
      rev: 1,
      root: 'root',
      elements: {
        root: { id: 'root', type: 'Stack', children: ['title', 'refund'] },
        title: { id: 'title', type: 'Heading', props: { text: 'Teapot arrived without its lid' } },
        refund: {
          id: 'refund',
          type: 'ApprovalCard',
          props: {
            title: 'Refund the price of the lid',
            rationale: 'The customer reported the missing lid within 14 days.',
            action: REFUND,
          },
        },
      },
      state: {},
    }),
    host: hostWith(null),
    commands: {
      starting: false,
      cancelling: false,
      retrying: false,
      failure: null,
      failureTone: 'problem',
      start: () => undefined,
      cancel: () => undefined,
      retry: () => undefined,
    },
  },
} satisfies Meta<typeof CaseView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Available: Story = {};

export const AlreadyDone: Story = {
  args: { host: hostWith('already_requested', [requested('executed')]) },
};

export const WaitingForApproval: Story = {
  args: { host: hostWith('already_requested', [requested('pending_approval')]) },
};

export const BeingCarriedOut: Story = {
  args: { host: hostWith('already_requested', [requested('executing')]) },
};

export const CaseClosed: Story = { args: { host: hostWith('case_closed') } };

/** The page could not read what the server would do. */
export const NotRead: Story = {
  args: {
    host: {
      ...hostWith(null),
      describeAction: () => Promise.reject(new Error('Invented failure')),
    },
  },
};

export const FirstView: Story = {
  args: {
    published: false,
    run: {
      id: newId('run'),
      status: 'composing',
      phase: 'composing',
      errorCode: null,
      errorMessage: null,
    },
  },
};
