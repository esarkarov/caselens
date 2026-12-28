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

/** Sends one role change at a time and says what the server answered; then the list is read again. */
export function useRoleChange() {
  const client = useQueryClient();
  const [notice, setNotice] = useState<RoleChangeNotice | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  const change = useCallback(
    async (memberId: string, role: Role) => {
      if (busy.current) return;
      busy.current = true;
      setSending(true);
      const announce = (outcome: RoleChangeOutcome) => {
        setNotice((previous) => ({ id: (previous?.id ?? 0) + 1, outcome }));
      };
      announce({ kind: 'sending' });
      let outcome: RoleChangeOutcome;
      try {
        outcome = { kind: 'changed', member: (await changeMemberRole(memberId, role)).member };
      } catch (error) {
        outcome = refusedOutcome(error);
      }
      announce(outcome);
      await client.invalidateQueries({ queryKey: memberKeys.list() });
      busy.current = false;
      setSending(false);
    },
    [client],
  );

  return { notice, sending, change };
}
