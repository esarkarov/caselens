'use client';

import { ROLES, type Member, type Role } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { meQuery } from '@/entities/person';
import { keepsContent } from '@/shared/api-client';
import { ROLE_LABELS } from '@/shared/constants/role-labels';
import { useMinWidth } from '@/shared/hooks/use-min-width';
import { Button } from '@/shared/ui/button';
import { FIELD } from '@/shared/ui/field';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Modal, ModalActions, ModalCancel } from '@/shared/ui/modal';
import { Notice } from '@/shared/ui/notice';
import { RequestProblem } from '@/shared/ui/request-problem';
import { ScrollRegion } from '@/shared/ui/scroll-region';
import { TABLE, TABLE_CELL, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';
import { UpdatingBeside } from '@/shared/ui/updating';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import { membersQuery } from '../api/members';
import {
  useRoleChange,
  type RoleChangeNotice,
  type SentRoleChange,
} from '../hooks/use-role-change';
import { describeRoleChange, toneOfRoleChange } from '../utils/explain-role-change';
import { MemberSkeleton } from './member-skeleton';
import { RolePermissionsTable } from './role-permissions-table';

const MEMBERS_CAPTION = 'Members and their roles';

interface Asked {
  readonly member: Member;
  readonly role: Role;
}

const confirmation = ({ member, role }: Asked) =>
  `Change ${member.name} from ${ROLE_LABELS[member.role]} to ${ROLE_LABELS[role]}? The new role applies from their next request.`;

const noticeOf = (
  { id, outcome }: RoleChangeNotice,
  changing: SentRoleChange | null,
  members: readonly Member[],
) => {
  const member = members.find((known) => known.id === changing?.memberId);
  return {
    id,
    tone: toneOfRoleChange(outcome),
    text: describeRoleChange(outcome),
    roomFor:
      outcome.kind === 'sending' && changing !== null && member !== undefined
        ? titleAndDetail(
            describeRoleChange({ kind: 'changed', member: { ...member, role: changing.role } }),
          ).detail
        : undefined,
  };
};

interface RoleChoiceProps {
  readonly member: Member;
  /** The change of this member is on its way. */
  readonly changing: boolean;
  /** A change of any member is on its way, so no other starts. */
  readonly sending: boolean;
  /** Another administrator who is the last one, as after the viewer's own role was changed. */
  readonly onlyAdmin: boolean;
  readonly onAsk: (role: Role) => void;
}

function RoleChoice({ member, changing, sending, onlyAdmin, onAsk }: RoleChoiceProps) {
  const [role, setRole] = useState<Role>(member.role);
  const selectId = useId();
  const refusal = () => {
    if (changing) return null;
    if (sending) return 'Wait for the answer to the last change.';
    if (role === member.role) return 'Choose another role first.';
    return onlyAdmin ? 'The only administrator. The organization must keep one.' : null;
  };
  const disabledReason = refusal();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={selectId} className="sr-only">
        New role for {member.name}
      </label>
      <select
        id={selectId}
        value={role}
        disabled={changing}
        onChange={(event) => {
          const chosen = ROLES.find((known) => known === event.target.value);
          if (chosen !== undefined) setRole(chosen);
        }}
        className={FIELD}
      >
        {ROLES.map((known) => (
          <option key={known} value={known}>
            {ROLE_LABELS[known]}
          </option>
        ))}
      </select>
      <Button
        variant="outline"
        size="small"
        aria-label={changing ? undefined : `Change role: ${member.name}`}
        pending={changing}
        pendingWords="Changing…"
        {...(disabledReason === null ? {} : { disabledReason })}
        onClick={() => {
          onAsk(role);
        }}
      >
        Change role
      </Button>
    </div>
  );
}

interface MemberListProps {
  readonly members: readonly Member[];
  readonly changeOf: (member: Member) => ReactNode;
}

const MemberTable = ({ members, changeOf }: MemberListProps) => (
  <ScrollRegion label={MEMBERS_CAPTION}>
    <table className={TABLE}>
      <caption className="sr-only">{MEMBERS_CAPTION}</caption>
      <thead>
        <tr className={TABLE_HEAD_ROW}>
          {['Name', 'Email', 'Role', 'Change role'].map((column) => (
            <th key={column} scope="col" className={TABLE_CELL}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {members.map((member) => (
          <tr key={member.id} className={TABLE_ROW}>
            <th scope="row" className={`${TABLE_CELL} font-semibold`}>
              {member.name}
            </th>
            <td className={TABLE_CELL}>{member.email}</td>
            <td className={TABLE_CELL}>{ROLE_LABELS[member.role]}</td>
            <td className={TABLE_CELL}>{changeOf(member)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </ScrollRegion>
);

const MemberCards = ({ members, changeOf }: MemberListProps) => (
  <ul aria-label={MEMBERS_CAPTION} className="flex flex-col border-t-2 border-ink text-body">
    {members.map((member) => (
      <li key={member.id} className="flex flex-col gap-1 border-b border-line py-3 wrap-anywhere">
        <span className="font-semibold">{member.name}</span>
        <span className="text-ink2">{member.email}</span>
        <span>{ROLE_LABELS[member.role]}</span>
        <div className="pt-1">{changeOf(member)}</div>
      </li>
    ))}
  </ul>
);

/** The members, their roles and what each role can do; only an administrator gets the list. */
export function MemberSettings() {
  const Members = useMinWidth('640px') ? MemberTable : MemberCards;
  const me = useQuery(meQuery());
  const members = useQuery(membersQuery());
  const { notice, changing, sending, change } = useRoleChange();
  const [asked, setAsked] = useState<Asked | null>(null);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const retried = useRef(false);
  const loaded = members.data !== undefined && me.data !== undefined;

  // "Try again" leaves the page with the failed read: `place` holds the focus until the list is there.
  useEffect(() => {
    if (!loaded || !retried.current) return;
    retried.current = false;
    if (document.activeElement === place.current) heading.current?.focus();
  }, [loaded]);

  const failed = members.error ?? me.error;
  if (failed && !keepsContent(failed)) {
    return (
      <RequestProblem
        error={failed}
        words={{
          403: {
            title: 'Members are not available for your role.',
            detail: 'Administrators manage members and roles.',
          },
        }}
      />
    );
  }
  // Only what failed is read again, and a second fast click joins the request of the first.
  const readAgain = () => {
    if (members.error) void members.refetch({ cancelRefetch: false });
    if (me.error) void me.refetch({ cancelRefetch: false });
  };
  const problem = failed ? (
    <RequestProblem
      error={failed}
      retry={{
        missing: loaded
          ? 'The list could not be refreshed, so it may be out of date.'
          : 'The members could not be loaded.',
        onRetry: () => {
          if (!loaded) {
            retried.current = true;
            place.current?.focus();
          }
          readAgain();
        },
        kept: loaded,
        retrying: (members.isError && members.isFetching) || (me.isError && me.isFetching),
        focusAfter: place,
      }}
    />
  ) : null;

  const ownUserId = me.data?.principal.userId;
  const rows = members.data?.members ?? [];
  const oneAdmin = rows.filter(({ role }) => role === 'admin').length === 1;
  const changeOf = (member: Member) => {
    const onlyAdmin = oneAdmin && member.role === 'admin';
    if (member.userId === ownUserId) {
      return (
        <span className="text-ink2">
          You. Nobody changes their own role.
          {onlyAdmin
            ? ' You are also the only administrator, and the organization must keep one.'
            : ''}
        </span>
      );
    }
    return (
      <RoleChoice
        key={member.role}
        member={member}
        changing={member.id === changing?.memberId}
        sending={sending}
        onlyAdmin={onlyAdmin}
        onAsk={(role) => {
          setAsked({ member, role });
        }}
      />
    );
  };

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        <div className="flex items-center">
          <h2
            id={headingId}
            ref={heading}
            tabIndex={-1}
            className={`text-view-heading ${FOCUS_RING_ANY}`}
          >
            Members
          </h2>
          {loaded && !failed && members.isFetching ? <UpdatingBeside /> : null}
        </div>
        <p className="text-body text-ink2">
          Choose a new role for a member and confirm it. Nobody changes their own role, the
          organization always keeps an administrator, and a new role applies from the member’s next
          request. Members are not invited or removed here.
        </p>
        {loaded ? (
          <Notice label="Role change result" notice={notice && noticeOf(notice, changing, rows)} />
        ) : null}
        <div ref={place} tabIndex={-1} className={`flex flex-col gap-4 ${FOCUS_RING}`}>
          {problem}
          {loaded ? (
            <Members members={rows} changeOf={changeOf} />
          ) : failed ? null : (
            <>
              <p role="status" className="sr-only">
                Loading members…
              </p>
              <MemberSkeleton />
            </>
          )}
        </div>
        <Modal
          open={asked !== null}
          title="Change this member’s role?"
          description={asked === null ? '' : confirmation(asked)}
          onDismiss={() => {
            setAsked(null);
          }}
          focusAfterDismiss={(opener) => {
            (opener?.isConnected ? opener : heading.current)?.focus();
          }}
        >
          <ModalActions>
            {/* First, so that it takes focus: a held Enter key must not confirm. */}
            <ModalCancel />
            <Button
              disabled={sending}
              onClick={() => {
                if (asked === null) return;
                setAsked(null);
                void change(asked.member.id, asked.role);
              }}
            >
              Change role
            </Button>
          </ModalActions>
        </Modal>
      </section>
      <RolePermissionsTable />
    </div>
  );
}
