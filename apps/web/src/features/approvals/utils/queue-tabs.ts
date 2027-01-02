import type { ApprovalStatus } from '@caselens/contracts';

export interface QueueTab {
  readonly status: ApprovalStatus;
  readonly label: string;
  /** Names the list for a screen reader. */
  readonly listLabel: string;
  readonly emptyTitle: string;
  /** What will appear in the empty list. */
  readonly emptyDetail: string;
}

const WAITING: QueueTab = {
  status: 'pending',
  label: 'Waiting',
  listLabel: 'Pending approvals',
  emptyTitle: 'No request is waiting.',
  emptyDetail: "Requests over an agent's limit appear here.",
};

export const QUEUE_TABS: readonly QueueTab[] = [
  WAITING,
  {
    status: 'approved',
    label: 'Approved',
    listLabel: 'Approved requests',
    emptyTitle: 'No request was approved yet.',
    emptyDetail: 'Approved requests and their results appear here.',
  },
  {
    status: 'rejected',
    label: 'Rejected',
    listLabel: 'Rejected requests',
    emptyTitle: 'No request was rejected yet.',
    emptyDetail: 'Rejected requests and the reasons appear here.',
  },
  {
    status: 'expired',
    label: 'Expired',
    listLabel: 'Expired requests',
    emptyTitle: 'No request has expired.',
    emptyDetail: 'Requests that nobody decided in time appear here.',
  },
];

/** The tab for the status in an address; anything else is the first tab. */
export const tabForStatus = (addressStatus: string | null): QueueTab =>
  QUEUE_TABS.find(({ status }) => status === addressStatus) ?? WAITING;

export const tabAddress = (status: ApprovalStatus): string =>
  status === WAITING.status ? '/approvals' : `/approvals?status=${status}`;
