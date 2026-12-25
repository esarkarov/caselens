import type { CaseStatus, CaseType } from '@caselens/contracts';

export const CASE_TYPE_WORDS: Readonly<Record<CaseType, string>> = {
  late_delivery: 'Late delivery',
  damaged_item: 'Damaged item',
  account_access: 'Account access',
  missing_information: 'Missing information',
  conflicting_events: 'Conflicting events',
};

export const CASE_STATUS_WORDS: Readonly<Record<CaseStatus, string>> = {
  open: 'Open',
  pending: 'Pending',
  resolved: 'Resolved',
  closed: 'Closed',
};
