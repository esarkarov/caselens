import type { Role } from '@caselens/contracts';

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  tier1: 'Tier 1 agent',
  tier2: 'Tier 2 agent',
  manager: 'Manager',
  admin: 'Administrator',
};

/** The role inside a sentence, such as "Needs approval by a tier 2 agent". */
export const ROLE_WORDS: Readonly<Record<Role, string>> = {
  tier1: 'a tier 1 agent',
  tier2: 'a tier 2 agent',
  manager: 'a manager',
  admin: 'an administrator',
};
