import Link from 'next/link';

import { ApiError, isRequestNotVerified, tooManyRequestsWait } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

const MESSAGES: Readonly<Partial<Record<number, string>>> = {
  400: 'That page does not exist.',
  403: 'Your role has no access to this.',
  404: 'That page does not exist.',
};

export interface RequestProblemProps {
  readonly error: unknown;
  /** For one part of a page: says what is missing and offers to ask again without a reload. */
  readonly retry?: { readonly missing: string; readonly onRetry: () => void };
}

export function RequestProblem({ error, retry }: RequestProblemProps) {
  const status = error instanceof ApiError ? error.status : 0;
  const wait = tooManyRequestsWait(error);
  if (retry !== undefined && status !== 401 && !isRequestNotVerified(error)) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-body text-ink">
        <p>
          {retry.missing}
          {wait === null ? null : ` Too many requests in a short time. Try again ${wait}.`}
        </p>
        <Button variant="outline" size="small" onClick={retry.onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  if (isRequestNotVerified(error)) {
    return (
      <p role="alert" className="text-body text-ink">
        This page is out of date. Reload the page.
      </p>
    );
  }
  if (wait !== null) {
    return (
      <p role="alert" className="text-body text-ink">
        {`Too many requests in a short time, so nothing was loaded. Reload the page ${wait}.`}
      </p>
    );
  }
  return (
    <p role="alert" className="text-body text-ink">
      {status === 401 ? (
        <>
          You are signed out.{' '}
          <Link className={`text-accent underline ${FOCUS_RING}`} href="/sign-in">
            Sign in
          </Link>
        </>
      ) : (
        (MESSAGES[status] ?? 'Something went wrong. Reload the page to try again.')
      )}
    </p>
  );
}
