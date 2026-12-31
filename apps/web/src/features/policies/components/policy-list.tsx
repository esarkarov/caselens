'use client';

import type { PolicyVersionSummary } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type Ref } from 'react';

import { policiesQuery } from '@/entities/policy';
import { ApiError, isFinalAnswer } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { LoadingRows } from '@/shared/ui/loading-rows';
import { RequestProblem } from '@/shared/ui/request-problem';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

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

interface VersionsProps {
  readonly versions: readonly PolicyVersionSummary[];
  readonly headingRef: Ref<HTMLHeadingElement>;
}

function Versions({ versions, headingRef }: VersionsProps) {
  if (versions.length === 0) {
    return (
      <p className="text-body text-ink2">No policy version is recorded for your organization.</p>
    );
  }
  const active = versions.find(({ status }) => status === 'active');
  return (
    <div className="flex flex-col gap-10">
      <p className="max-w-prose text-body text-ink2">
        The server checks the refund limits. Whether a clause applies is for a person to decide.
      </p>
      {active === undefined ? (
        <p className="text-body">No policy version is in force.</p>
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

  const tryAgain = () => {
    retried.current = true;
    place.current?.focus();
    void policies.refetch();
  };

  const content = () => {
    if (policies.error instanceof ApiError && policies.error.status === 403) {
      return (
        <p role="alert" className="text-body">
          Policies are not available for your role.
        </p>
      );
    }
    if (policies.data) return <Versions versions={policies.data.items} headingRef={heading} />;
    if (policies.error) {
      return (
        <RequestProblem
          error={policies.error}
          {...(isFinalAnswer(policies.error)
            ? {}
            : { retry: { missing: 'The policies could not be loaded.', onRetry: tryAgain } })}
        />
      );
    }
    return (
      <>
        <p role="status" className="text-body text-ink2">
          Loading policies…
        </p>
        <LoadingRows />
      </>
    );
  };

  return (
    <div ref={place} tabIndex={-1} className={`flex flex-col gap-4 ${FOCUS_RING}`}>
      {content()}
    </div>
  );
}
