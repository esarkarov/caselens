import Link from 'next/link';

import { ApiError, isRequestNotVerified, tooManyRequestsWait } from '@/shared/api-client';

const MESSAGES: Readonly<Partial<Record<number, string>>> = {
  400: 'That page does not exist.',
  403: 'Your role has no access to this.',
  404: 'That page does not exist.',
};

export function RequestProblem({ error }: Readonly<{ error: unknown }>) {
  const status = error instanceof ApiError ? error.status : 0;
  const wait = tooManyRequestsWait(error);
  if (isRequestNotVerified(error)) {
    return (
      <p role="alert" className="text-sm text-slate-900">
        This page is out of date. Reload the page.
      </p>
    );
  }
  if (wait !== null) {
    return (
      <p role="alert" className="text-sm text-slate-900">
        {`Too many requests in a short time, so nothing was loaded. Reload the page ${wait}.`}
      </p>
    );
  }
  return (
    <p role="alert" className="text-sm text-slate-900">
      {status === 401 ? (
        <>
          You are signed out.{' '}
          <Link className="underline" href="/sign-in">
            Sign in
          </Link>
        </>
      ) : (
        (MESSAGES[status] ?? 'Something went wrong. Reload the page to try again.')
      )}
    </p>
  );
}
