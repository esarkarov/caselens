import { ListMembersResponse, MemberResponse, type Role } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { httpClient } from '@/shared/api';

export const memberKeys = {
  list: () => ['settings', 'members'] as const,
};

export const membersQuery = () =>
  queryOptions({
    queryKey: memberKeys.list(),
    queryFn: ({ signal }) => httpClient.get('/members', ListMembersResponse, { signal }),
    staleTime: 0,
  });

export const changeMemberRole = (memberId: string, role: Role) =>
  httpClient.patch(`/members/${encodeURIComponent(memberId)}`, { role }, MemberResponse);
