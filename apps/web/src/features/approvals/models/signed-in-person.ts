import type { Principal } from '@caselens/contracts';

export type SignedInPerson = Pick<Principal, 'userId' | 'role'>;
