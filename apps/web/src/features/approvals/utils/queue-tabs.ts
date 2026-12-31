import type { ApprovalStatus } from '@caselens/contracts';

export interface QueueTab {
  readonly status: ApprovalStatus;
  readonly label: string;
  /** Names the list for a screen reader. */
  readonly list: string;
  readonly empty: string;
  /** What will appear in the empty list. */
  readonly appears: string;
}

const WAITING: QueueTab = {
  status: 'pending',
  label: 'Waiting',
  list: 'Pending approvals',
  empty: 'No request is waiting.',
  appears: "Requests over an agent's limit appear here.",
};

export const QUEUE_TABS: readonly QueueTab[] = [
  WAITING,
  {
    status: 'approved',
    label: 'Approved',
    list: 'Approved requests',
    empty: 'No request was approved yet.',
    appears: 'Approved requests and their results appear here.',
  },
  {
    status: 'rejected',
    label: 'Rejected',
    list: 'Rejected requests',
    empty: 'No request was rejected yet.',
    appears: 'Rejected requests and the reasons appear here.',
  },
  {
    status: 'expired',
    label: 'Expired',
    list: 'Expired requests',
    empty: 'No request has expired.',
    appears: 'Requests that nobody decided in time appear here.',
  },
];

/** The tab an address names; anything else is the first tab. */
export const tabOf = (asked: string | null): QueueTab =>
  QUEUE_TABS.find(({ status }) => status === asked) ?? WAITING;

export const tabAddress = (status: ApprovalStatus): string =>
  status === WAITING.status ? '/approvals' : `/approvals?status=${status}`;
