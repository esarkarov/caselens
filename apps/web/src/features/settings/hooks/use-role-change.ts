import type { Role } from '@caselens/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import { changeMemberRole, memberKeys } from '../api/members';
import { refusedOutcome } from '../api/role-change-error';
import type { RoleChangeOutcome } from '../models/role-change-outcome';

export interface RoleChangeNotice {
  /** Grows with every notice, so the same outcome twice is still announced. */
  readonly id: number;
  readonly outcome: RoleChangeOutcome;
}

/** The change on its way; until its answer and the fresh list are there, no other is sent. */
export interface SentRoleChange {
  readonly memberId: string;
  readonly role: Role;
}

async function outcomeOf(memberId: string, role: Role): Promise<RoleChangeOutcome> {
  try {
    return { kind: 'changed', member: (await changeMemberRole(memberId, role)).member };
  } catch (error) {
    return refusedOutcome(error);
  }
}

/** Sends one role change at a time and says what the server answered; then the list is read again. */
export function useRoleChange() {
  const client = useQueryClient();
  const [notice, setNotice] = useState<RoleChangeNotice | null>(null);
  const [changing, setChanging] = useState<SentRoleChange | null>(null);
  const busy = useRef(false);

  const change = useCallback(
    async (memberId: string, role: Role) => {
      if (busy.current) return;
      busy.current = true;
      setChanging({ memberId, role });
      const announce = (outcome: RoleChangeOutcome) => {
        setNotice((previous) => ({ id: (previous?.id ?? 0) + 1, outcome }));
      };
      const readAgain = () => client.invalidateQueries({ queryKey: memberKeys.list() });
      announce({ kind: 'sending' });
      try {
        let outcome: RoleChangeOutcome;
        try {
          outcome = await outcomeOf(memberId, role);
        } catch (error) {
          announce({ kind: 'failed' });
          await readAgain();
          throw error;
        }
        announce(outcome);
        await readAgain();
      } finally {
        // Safe after an unexpected error too: the server writes nothing for a role already set.
        busy.current = false;
        setChanging(null);
      }
    },
    [client],
  );

  return { notice, changing, sending: changing !== null, change };
}
