import { z } from 'zod';

import { OrganizationId, UserId } from './ids';

export const ROLES = ['tier1', 'tier2', 'manager', 'admin'] as const;

export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

export const Principal = z.object({
  userId: UserId,
  organizationId: OrganizationId,
  role: Role,
});
export type Principal = z.infer<typeof Principal>;
