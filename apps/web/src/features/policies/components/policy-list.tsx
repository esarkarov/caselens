'use client';

import type { PolicyVersionSummary } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { policiesQuery } from '@/entities/policy';
import { ApiError } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { RequestProblem } from '@/shared/ui/request-problem';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import { PolicyVersionBody } from './policy-version';

const STATUS_WORDS: Readonly<Record<PolicyVersionSummary['status'], string>> = {
  active: 'in force',
  draft: 'draft',
  retired: 'retired',
};

function VersionHeading({ id, version }: Readonly<{ id: string; version: PolicyVersionSummary }>) {
  return (
    <div className="flex flex-col gap-1">
      <h2 id={id} className="text-view-heading">
        Version {version.version}, {STATUS_WORDS[version.status]}
      </h2>
      <p className="text-label text-ink2">
        {version.status === 'active' ? null : 'Not in force. '}
        Created <time dateTime={version.createdAt}>{formatUtcDateTime(version.createdAt)}</time>
      </p>
    </div>
  );
}

function VersionInForce({ version }: Readonly<{ version: PolicyVersionSummary }>) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-5">
      <VersionHeading id={heading} version={version} />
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

/** The organization's policy versions as the server holds them. Nothing here can change them. */
export function PolicyList() {
  const policies = useQuery(policiesQuery());
  if (policies.error instanceof ApiError && policies.error.status === 403) {
    return (
      <p role="alert" className="text-body">
        Policies are not available for your role.
      </p>
    );
  }
  if (!policies.data) {
    return policies.error ? (
      <RequestProblem
        error={policies.error}
        retry={{
          missing: 'The policies could not be loaded.',
          onRetry: () => void policies.refetch(),
        }}
      />
    ) : (
      <p role="status" className="text-body text-ink2">
        Loading policies…
      </p>
    );
  }
  const versions = policies.data.items;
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
        <VersionInForce version={active} />
      )}
      {versions
        .filter((version) => version !== active)
        .map((version) => (
          <OtherVersion key={version.id} version={version} />
        ))}
    </div>
  );
}
