import { useQuery } from '@tanstack/react-query';

import { meQuery } from '../api/me';

export const useMe = () => useQuery(meQuery());
