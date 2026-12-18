import type { Role } from '@caselens/contracts';

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  tier1: 'Tier 1 agent',
  tier2: 'Tier 2 agent',
  manager: 'Manager',
  admin: 'Administrator',
};
