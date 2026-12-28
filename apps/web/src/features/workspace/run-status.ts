import { ACTIVE_RUN_STATUSES, type RunStatus } from '@caselens/contracts';

export const isActiveRun = (status: RunStatus | undefined): boolean =>
  status !== undefined && (ACTIVE_RUN_STATUSES as readonly RunStatus[]).includes(status);
