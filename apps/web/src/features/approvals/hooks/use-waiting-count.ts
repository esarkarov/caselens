import { getWaitingCountLabel } from '../utils/queue';
import { useApprovalsQuery } from './use-approvals-query';

export function useWaitingCount(userId: string | undefined): string | null {
  const { data, isError } = useApprovalsQuery('pending');
  return getWaitingCountLabel({ data, isError }, userId);
}
