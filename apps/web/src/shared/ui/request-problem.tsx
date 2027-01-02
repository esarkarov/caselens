'use client';

import { FileQuestionMark, LockKeyhole, LogIn, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

import { ApiError, isRateLimited, isRequestNotVerified } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { Message } from '@/shared/ui/message';
import { titleAndDetail } from '@/shared/utils/title-and-detail';
import { describeWaitingTime } from '@/shared/utils/waiting-time';

interface AnswerWords {
  readonly title: string;
  readonly detail?: ReactNode;
}

interface Answer extends AnswerWords {
  readonly icon: LucideIcon;
}

const NOT_FOUND: Answer = { icon: FileQuestionMark, title: 'That page does not exist.' };

/** What the server answered for good: no fault, and trying again changes nothing. */
const ANSWERS: Readonly<Partial<Record<number, Answer>>> = {
  400: NOT_FOUND,
  401: {
    icon: LogIn,
    title: 'You are signed out.',
    detail: (
      <Link className={`text-accent underline ${FOCUS_RING}`} href="/sign-in">
        Sign in
      </Link>
    ),
  },
  403: {
    icon: LockKeyhole,
    title: 'Your role has no access to this.',
    detail: 'An administrator can change your role.',
  },
  404: NOT_FOUND,
};

export interface RetryOffer {
  /** Says what could not be loaded. */
  readonly missing: string;
  /** Without it no button: asking again cannot help, or the page has one of its own for it. */
  readonly onRetry?: (() => void) | undefined;
  /** The last answer is still on the page, so this is a warning and no error. */
  readonly kept?: boolean;
  /** The new request is on its way while this message stays. */
  readonly retrying?: boolean;
  /** Takes the focus if the message goes while the focus is in it. */
  readonly focusAfter?: RefObject<HTMLElement | null>;
}

export interface RequestProblemProps {
  readonly error: unknown;
  /** For one part of a page: says what is missing and offers to ask again without a reload. */
  readonly retry?: RetryOffer;
  /** The page's own words for no access and for not found, which know who has access. */
  readonly words?: { readonly 403?: AnswerWords; readonly 404?: AnswerWords };
}

/** Reads the ref late: an element around the message is set only after the message's own effects. */
const focusOn = (target: RefObject<HTMLElement | null> | undefined) => target?.current?.focus();

function RetryProblem({
  wait,
  missing,
  onRetry,
  kept = false,
  retrying = false,
  focusAfter,
}: RetryOffer & Readonly<{ wait: string | null }>) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const message = ref.current;
    // React runs this before it takes the message off the page, so the focus is still in it.
    return () => {
      if (message?.contains(document.activeElement)) focusOn(focusAfter);
    };
  }, [focusAfter]);
  const text = `${missing}${wait === null ? '' : ` Too many requests in a short time. Try again ${wait}.`}`;
  return (
    <div ref={ref}>
      <Message
        tone={kept ? 'warning' : 'problem'}
        {...titleAndDetail(text)}
        action={
          onRetry === undefined ? null : (
            <Button
              variant="outline"
              size="small"
              pending={retrying}
              pendingWords="Trying again…"
              onClick={onRetry}
            >
              Try again
            </Button>
          )
        }
        // Without the role while it tries again, so that the same failure is announced once more.
        {...(retrying ? {} : { live: { role: 'alert' } })}
      />
    </div>
  );
}

/** Why a page or a part of it is not here. A failed read changes nothing on the server. */
export function RequestProblem({ error, retry, words }: RequestProblemProps) {
  const status = error instanceof ApiError ? error.status : 0;
  const wait =
    error instanceof ApiError && isRateLimited(error)
      ? describeWaitingTime(error.retryAfterSeconds)
      : null;
  const outOfDate = isRequestNotVerified(error);
  if (retry !== undefined && status !== 401 && !outOfDate) {
    return <RetryProblem wait={wait} {...retry} />;
  }
  const answer = outOfDate ? undefined : ANSWERS[status];
  if (answer !== undefined) {
    const own = status === 403 || status === 404 ? words?.[status] : undefined;
    return (
      <Message tone="progress" icon={answer.icon} {...(own ?? answer)} live={{ role: 'alert' }} />
    );
  }
  const text = outOfDate
    ? 'This page is out of date. Reload the page.'
    : wait === null
      ? 'Something went wrong. Reload the page to try again.'
      : `Too many requests in a short time, so nothing was loaded. Reload the page ${wait}.`;
  return <Message tone="problem" {...titleAndDetail(text)} live={{ role: 'alert' }} />;
}
