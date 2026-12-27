import type { Role } from '@caselens/contracts';

/** What a role may do, as `tests/repo/src/role-permissions.test.ts` reads it from the server. */
export type Access =
  | 'no'
  | 'yes'
  | 'assigned_cases'
  | 'every_case'
  | 'own_runs'
  | 'every_run'
  | 'without_details'
  /** Up to the refund limit of the role in the active policy. */
  | 'up_to_limit';

export interface Permission {
  readonly id: string;
  readonly words: string;
  readonly access: Readonly<Record<Role, Access>>;
}

export const ACCESS_WORDS: Readonly<Record<Exclude<Access, 'up_to_limit'>, string>> = {
  no: 'No',
  yes: 'Yes',
  assigned_cases: 'Cases assigned to them',
  every_case: 'Every case',
  own_runs: 'Runs they started',
  every_run: 'Runs of every member',
  without_details: 'Yes, without details or case content',
};

/** The server decides each of these again on every request; this only says what it decides. */
export const ROLE_PERMISSIONS: readonly Permission[] = [
  {
    id: 'cases',
    words: 'Work on cases and read their log',
    access: { tier1: 'assigned_cases', tier2: 'every_case', manager: 'every_case', admin: 'no' },
  },
  {
    id: 'refund',
    words: 'Refund an order without approval',
    access: { tier1: 'up_to_limit', tier2: 'up_to_limit', manager: 'up_to_limit', admin: 'no' },
  },
  {
    id: 'approve',
    words: 'Decide the refund requests of others',
    access: { tier1: 'no', tier2: 'up_to_limit', manager: 'up_to_limit', admin: 'no' },
  },
  {
    id: 'policies',
    words: 'Read the policies',
    access: { tier1: 'yes', tier2: 'yes', manager: 'yes', admin: 'yes' },
  },
  {
    id: 'usage',
    words: 'See usage and cost',
    access: { tier1: 'own_runs', tier2: 'own_runs', manager: 'every_run', admin: 'every_run' },
  },
  {
    id: 'audit',
    words: 'Read the audit log',
    access: { tier1: 'no', tier2: 'no', manager: 'yes', admin: 'without_details' },
  },
  {
    id: 'members',
    words: 'See the members and change their roles',
    access: { tier1: 'no', tier2: 'no', manager: 'no', admin: 'yes' },
  },
];
