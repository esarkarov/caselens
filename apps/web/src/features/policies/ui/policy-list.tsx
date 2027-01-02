'use client';

import type { PolicyVersionSummary } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { useEffect, useId, useRef, useState, type Ref } from 'react';

import { policiesQuery } from '@/entities/policy';
import { isFinalAnswer, keepsContent } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';
import { UpdatingBeside } from '@/shared/ui/updating';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import { PolicySkeleton } from './policy-skeleton';
import { PolicyVersionBody } from './policy-version';

const STATUS_WORDS: Readonly<Record<PolicyVersionSummary['status'], string>> = {
  active: 'in force',
  draft: 'draft',
  retired: 'retired',
};

interface VersionHeadingProps {
  readonly id: string;
  readonly version: PolicyVersionSummary;
  /** Lets the heading take the focus from code. */
  readonly headingRef?: Ref<HTMLHeadingElement>;
}

function VersionHeading({ id, version, headingRef }: VersionHeadingProps) {
  return (
    <div className="flex flex-col gap-1">
      <h2
        id={id}
        className={`text-view-heading ${FOCUS_RING_ANY}`}
        {...(headingRef === undefined ? {} : { ref: headingRef, tabIndex: -1 })}
      >
        Version {version.version}, {STATUS_WORDS[version.status]}
      </h2>
      <p className="text-label text-ink2">
        {version.status === 'active' ? null : 'Not in force. '}
        Created <time dateTime={version.createdAt}>{formatUtcDateTime(version.createdAt)}</time>
      </p>
    </div>
  );
}

interface VersionInForceProps {
  readonly version: PolicyVersionSummary;
  readonly headingRef: Ref<HTMLHeadingElement>;
}

function VersionInForce({ version, headingRef }: VersionInForceProps) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-5">
      <VersionHeading id={heading} version={version} headingRef={headingRef} />
      <PolicyVersionBody version={version} />
    </section>
  );
}

/** Closed until asked for, so its limits are never beside those in force by accident. */
function OtherVersion({ version }: Readonly<{ version: PolicyVersionSummary }>) {
  const [open, setOpen] = useState(false);
  const heading = useId();
  const panel = useId();
  return (
    <section
      aria-labelledby={heading}
      className="flex flex-col items-start gap-3 border-t border-line pt-5"
    >
      <VersionHeading id={heading} version={version} />
      <Button
        variant="outline"
        size="small"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        {open ? 'Hide' : 'Show'} version {version.version}
      </Button>
      <div id={panel} hidden={!open} className="w-full">
        {open ? <PolicyVersionBody version={version} /> : null}
      </div>
    </section>
  );
}

const Introduction = ({ updating = false }: Readonly<{ updating?: boolean }>) => (
  <div className="flex">
    <p className="max-w-prose text-body text-ink2">
      The server checks the refund limits. Whether a clause applies is for a person to decide.
    </p>
    {updating ? <UpdatingBeside /> : null}
  </div>
);

interface VersionsProps {
  readonly versions: readonly PolicyVersionSummary[];
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly updating: boolean;
}

function Versions({ versions, headingRef, updating }: VersionsProps) {
  if (versions.length === 0) {
    return (
      <EmptyState icon={Inbox} detail="The versions of your policy appear here.">
        No policy version is recorded for your organization.
      </EmptyState>
    );
  }
  const active = versions.find(({ status }) => status === 'active');
  return (
    <div className="flex flex-col gap-10">
      <Introduction updating={updating} />
      {active === undefined ? (
        <EmptyState icon={Inbox} detail="The versions below do not apply.">
          No policy version is in force.
        </EmptyState>
      ) : (
        <VersionInForce version={active} headingRef={headingRef} />
      )}
      {versions
        .filter((version) => version !== active)
        .map((version) => (
          <OtherVersion key={version.id} version={version} />
        ))}
    </div>
  );
}

/** The organization's policy versions as the server holds them. Nothing here can change them. */
export function PolicyList() {
  const policies = useQuery(policiesQuery());
  const place = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const retried = useRef(false);
  const loaded = policies.data !== undefined;

  // "Try again" leaves the page with the failed read: `place` holds the focus until there is a result.
  useEffect(() => {
    if (!loaded || !retried.current) return;
    retried.current = false;
    if (document.activeElement === place.current) heading.current?.focus();
  }, [loaded]);

  // A second fast click joins the request of the first.
  const readAgain = () => void policies.refetch({ cancelRefetch: false });
  const tryAgain = () => {
    retried.current = true;
    place.current?.focus();
    readAgain();
  };

  const content = () => {
    if (policies.data && keepsContent(policies.error)) {
      return (
        <>
          {policies.error ? (
            <RequestProblem
              error={policies.error}
              retry={{
                missing: 'The policies could not be refreshed, so this page may be out of date.',
                onRetry: readAgain,
                kept: true,
                retrying: policies.isFetching,
                focusAfter: place,
              }}
            />
          ) : null}
          <Versions
            versions={policies.data.items}
            headingRef={heading}
            updating={policies.isFetching && !policies.error}
          />
        </>
      );
    }
    if (policies.error) {
      return (
        <RequestProblem
          error={policies.error}
          words={{
            403: {
              title: 'Policies are not available for your role.',
              detail: 'An administrator can change your role.',
            },
          }}
          {...(isFinalAnswer(policies.error)
            ? {}
            : { retry: { missing: 'The policies could not be loaded.', onRetry: tryAgain } })}
        />
      );
    }
    return (
      <div className="flex flex-col gap-10">
        <Introduction />
        <p role="status" className="sr-only">
          Loading policies…
        </p>
        <PolicySkeleton />
      </div>
    );
  };

  return (
    <div ref={place} tabIndex={-1} className={`flex flex-col gap-4 ${FOCUS_RING}`}>
      {content()}
    </div>
  );
}
