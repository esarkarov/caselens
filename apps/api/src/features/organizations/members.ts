import type {
  ListMembersResponse,
  Member,
  MemberResponse,
  Principal,
  Role,
} from '@caselens/contracts';
import type { Database } from '@caselens/db';

import type { AuthPort, StoredMember } from '../../platform/auth';
import { shownMemberName } from '../../platform/member-name';
import { conflict, forbidden, notFound, validationFailed } from '../../platform/errors';
import type { AuditService } from '../audit';

/** The same cap as `ListMembersResponse.members` in `contracts`. */
export const MEMBERS_MAX = 500;

export const ROLE_CHANGED = 'member.role_changed';

export interface MembersDeps {
  readonly members: Pick<AuthPort, 'listMembers' | 'lockMembersForRoleChange' | 'setMemberRole'>;
  readonly audit: Pick<AuditService, 'append'>;
}

const toMember = ({ id, userId, name, email, role }: StoredMember): Member => ({
  id,
  userId,
  name: shownMemberName(name),
  email,
  role,
});

/** Only `admin` reads and changes members (ADR 0013, decisions 17 and 21). */
function requireAdmin(principal: Principal): void {
  if (principal.role !== 'admin') throw forbidden();
}

/**
 * Members of the caller's organization and their roles. A role change takes its locks on `member`
 * rows only and touches no session, so it never waits on a session writer, nor one on it.
 */
export function createMembersService(
  db: Database,
  deps: MembersDeps,
  { membersMax = MEMBERS_MAX } = {},
) {
  return {
    async list(principal: Principal): Promise<ListMembersResponse> {
      requireAdmin(principal);
      const stored = await deps.members.listMembers(principal.organizationId, membersMax + 1);
      if (stored.length > membersMax) {
        throw validationFailed('Too many members to list', [
          {
            path: '',
            message: `The organization has more than ${membersMax.toLocaleString('en')} members; the list is not paged yet`,
          },
        ]);
      }
      return { members: stored.map(toMember) };
    },

    /** Under one transaction: lock, check, write the role and its audit row (ADR 0013, decision 17). */
    async changeRole(
      principal: Principal,
      memberId: string,
      role: Role,
      requestId: string,
    ): Promise<MemberResponse> {
      requireAdmin(principal);
      const { organizationId } = principal;
      return db.transaction(async (tx) => {
        const locked = await deps.members.lockMembersForRoleChange(tx, organizationId, memberId);
        const target = locked.find((stored) => stored.id === memberId);
        if (!target) throw notFound('Member');
        const admins = locked.filter((stored) => stored.role === 'admin').length;
        if (target.role === 'admin' && role !== 'admin' && admins <= 1) {
          throw conflict('The organization must keep at least one admin');
        }
        if (target.userId === principal.userId) throw conflict('You cannot change your own role');
        if (target.role === role) return { member: toMember(target) };
        await deps.members.setMemberRole(tx, organizationId, memberId, role);
        await deps.audit.append(
          organizationId,
          {
            actorUserId: principal.userId,
            type: ROLE_CHANGED,
            subjectType: 'member',
            subjectId: memberId,
            requestId,
            details: { from: target.role, to: role },
          },
          tx,
        );
        return { member: toMember({ ...target, role }) };
      });
    },
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
