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
export const ROLE_CHANGE_REFUSED = 'member.role_change_refused';

const REFUSAL_MESSAGES = {
  last_admin: 'The organization must keep at least one admin',
  own_role: 'You cannot change your own role',
} as const;

type RoleChangeOutcome =
  | { readonly kind: 'done'; readonly member: Member }
  | {
      readonly kind: 'refused';
      readonly reason: keyof typeof REFUSAL_MESSAGES;
      readonly target: StoredMember;
    };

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

    /**
     * Under one transaction: lock, check, write the role and its audit row (ADR 0013, decision 17).
     * A refusal by role or by the guards is audited after that transaction, so its row is kept
     * (ADR 0014, D3).
     */
    async changeRole(
      principal: Principal,
      memberId: string,
      role: Role,
      requestId: string,
    ): Promise<MemberResponse> {
      const { organizationId } = principal;
      if (principal.role !== 'admin') {
        // The member id is unchecked input here, so the row names the organization instead.
        await deps.audit.append(organizationId, {
          actorUserId: principal.userId,
          type: ROLE_CHANGE_REFUSED,
          subjectType: 'organization',
          subjectId: organizationId,
          requestId,
          details: { reason: 'not_admin', to: role },
        });
        throw forbidden();
      }
      const outcome = await db.transaction(async (tx): Promise<RoleChangeOutcome> => {
        const locked = await deps.members.lockMembersForRoleChange(tx, organizationId, memberId);
        const target = locked.find((stored) => stored.id === memberId);
        if (!target) throw notFound('Member');
        const admins = locked.filter((stored) => stored.role === 'admin').length;
        if (target.role === 'admin' && role !== 'admin' && admins <= 1) {
          return { kind: 'refused', reason: 'last_admin', target };
        }
        if (target.userId === principal.userId) {
          return { kind: 'refused', reason: 'own_role', target };
        }
        if (target.role === role) return { kind: 'done', member: toMember(target) };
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
        return { kind: 'done', member: toMember({ ...target, role }) };
      });
      if (outcome.kind === 'done') return { member: outcome.member };

      const { reason, target } = outcome;
      await deps.audit.append(organizationId, {
        actorUserId: principal.userId,
        type: ROLE_CHANGE_REFUSED,
        subjectType: 'member',
        subjectId: target.id,
        requestId,
        details: { reason, from: target.role, to: role },
      });
      throw conflict(REFUSAL_MESSAGES[reason]);
    },
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
