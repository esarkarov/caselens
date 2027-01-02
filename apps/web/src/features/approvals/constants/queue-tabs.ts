import type { QueueTab } from '../models/queue';

export const WAITING_TAB: QueueTab = {
  status: 'pending',
  label: 'Waiting',
  listLabel: 'Pending approvals',
  emptyTitle: 'No request is waiting.',
  emptyDetail: "Requests over an agent's limit appear here.",
};

export const QUEUE_TABS: readonly QueueTab[] = [
  WAITING_TAB,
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
