import { useQuery } from '@tanstack/react-query';

import { membersQuery } from '../api/members';

export const useMembers = () => useQuery(membersQuery());
