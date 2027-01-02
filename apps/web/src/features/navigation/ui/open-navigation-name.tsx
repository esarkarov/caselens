'use client';

import { useQuery } from '@tanstack/react-query';

import { meQuery } from '@/entities/person';
import { useWaitingCount } from '@/features/approvals';

import { linksFor } from '../utils/links';
import { CountMarker } from './count-marker';

const NAME = 'Open navigation';

function NameWithCount({ userId }: Readonly<{ userId: string }>) {
  const count = useWaitingCount(userId);
  if (count === null) return <span className="sr-only">{NAME}</span>;
  return (
    <>
      <span className="sr-only">
        {NAME}. Approvals, {count} waiting
      </span>
      <span className="absolute -top-0.5 -right-1">
        <CountMarker count={count} />
      </span>
    </>
  );
}

/**
 * The name of the button that opens the drawer. The drawer hides the waiting count, so the button
 * shows it for the roles that have the Approvals link.
 */
export function OpenNavigationName() {
  const principal = useQuery(meQuery()).data?.principal;
  const hasApprovals =
    principal !== undefined && linksFor(principal.role).some(({ href }) => href === '/approvals');
  return hasApprovals ? (
    <NameWithCount userId={principal.userId} />
  ) : (
    <span className="sr-only">{NAME}</span>
  );
}
