import { ListMembersResponse, MemberResponse, type Role } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { apiGet, apiSend } from '@/shared/api-client';

export const memberKeys = {
  list: () => ['settings', 'members'] as const,
};

export const membersQuery = () =>
  queryOptions({
    queryKey: memberKeys.list(),
    queryFn: ({ signal }) => apiGet('/members', ListMembersResponse, { signal }),
    staleTime: 0,
  });

export const changeMemberRole = (memberId: string, role: Role) =>
  apiSend('PATCH', `/members/${encodeURIComponent(memberId)}`, { role }, MemberResponse);
