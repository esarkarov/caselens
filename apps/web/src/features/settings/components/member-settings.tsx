'use client';

import { ROLES, type Member, type Role } from '@caselens/contracts';
import { useId, useRef, useState } from 'react';

import { useMe } from '@/features/navigation';
import { ApiError } from '@/shared/api-client';
import { ROLE_LABELS } from '@/shared/lib/role-labels';
import { Button } from '@/shared/ui/button';
import { Modal, ModalCancel } from '@/shared/ui/modal';
import { Notice } from '@/shared/ui/notice';
import { RequestProblem } from '@/shared/ui/request-problem';
import { ScrollRegion } from '@/shared/ui/scroll-region';

import { useMembers } from '../queries';
import { describeRoleChange, toneOfRoleChange } from '../role-change-outcome';
import { useRoleChange } from '../use-role-change';

const MEMBERS_CAPTION = 'Members and their roles';

interface Asked {
  readonly member: Member;
  readonly role: Role;
}

const confirmation = ({ member, role }: Asked) =>
  `Change ${member.name} from ${ROLE_LABELS[member.role]} to ${ROLE_LABELS[role]}? The new role applies from their next request.`;

function RoleChoice({
  member,
  sending,
  onAsk,
}: Readonly<{ member: Member; sending: boolean; onAsk: (role: Role) => void }>) {
  const [role, setRole] = useState<Role>(member.role);
  const selectId = useId();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={selectId} className="sr-only">
        New role for {member.name}
      </label>
      <select
        id={selectId}
        value={role}
        onChange={(event) => {
          const chosen = ROLES.find((known) => known === event.target.value);
          if (chosen !== undefined) setRole(chosen);
        }}
        className="rounded-md border border-slate-400 px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
      >
        {ROLES.map((known) => (
          <option key={known} value={known}>
            {ROLE_LABELS[known]}
          </option>
        ))}
      </select>
      <Button
        variant="secondary"
        aria-label={`Change role: ${member.name}`}
        disabled={sending || role === member.role}
        onClick={() => {
          onAsk(role);
        }}
      >
        Change role
      </Button>
    </div>
  );
}

/** The organization's members and their roles; only an administrator gets the list. */
export function MemberSettings() {
  const me = useMe();
  const members = useMembers();
  const { notice, sending, change } = useRoleChange();
  const [asked, setAsked] = useState<Asked | null>(null);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  if (members.error instanceof ApiError && members.error.status === 403) {
    return (
      <p role="alert" className="text-sm">
        Members are not available for your role. Administrators manage members and roles.
      </p>
    );
  }
  if (members.error && !members.data) return <RequestProblem error={members.error} />;
  if (me.error) return <RequestProblem error={me.error} />;
  if (!members.data || !me.data) return <p className="text-sm text-slate-700">Loading members…</p>;

  const ownUserId = me.data.principal.userId;
  const rows = members.data.members;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2
        id={headingId}
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold focus:outline-2 focus:outline-offset-2 focus:outline-teal-800"
      >
        Members
      </h2>
      <p className="text-sm text-slate-700">
        Choose a new role for a member and confirm it. Nobody changes their own role, the
        organization always keeps an administrator, and a new role applies from the member’s next
        request. Members are not invited or removed here.
      </p>
      <Notice
        label="Role change result"
        notice={
          notice && {
            id: notice.id,
            tone: toneOfRoleChange(notice.outcome),
            text: describeRoleChange(notice.outcome),
          }
        }
      />
      {members.error ? (
        <p role="alert" className="text-sm">
          The list could not be refreshed, so it may be out of date.
        </p>
      ) : null}
      <ScrollRegion label={MEMBERS_CAPTION}>
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{MEMBERS_CAPTION}</caption>
          <thead>
            <tr className="border-b border-slate-400">
              <th scope="col" className="py-2 pr-4">
                Name
              </th>
              <th scope="col" className="py-2 pr-4">
                Email
              </th>
              <th scope="col" className="py-2 pr-4">
                Role
              </th>
              <th scope="col" className="py-2">
                Change role
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((member) => (
              <tr key={member.id} className="border-b border-slate-200">
                <th scope="row" className="py-2 pr-4 font-normal">
                  {member.name}
                </th>
                <td className="py-2 pr-4">{member.email}</td>
                <td className="py-2 pr-4">{ROLE_LABELS[member.role]}</td>
                <td className="py-2">
                  {member.userId === ownUserId ? (
                    <span className="text-slate-700">You. Your own role cannot be changed.</span>
                  ) : (
                    <RoleChoice
                      key={member.role}
                      member={member}
                      sending={sending}
                      onAsk={(role) => {
                        setAsked({ member, role });
                      }}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <Modal
        open={asked !== null}
        title="Change this member’s role"
        description={asked === null ? '' : confirmation(asked)}
        onDismiss={() => {
          setAsked(null);
        }}
        focusAfterDismiss={(opener) => {
          (opener?.isConnected ? opener : heading.current)?.focus();
        }}
      >
        <div className="flex flex-wrap gap-2">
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
        </div>
      </Modal>
    </section>
  );
}
