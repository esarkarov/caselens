'use client';

import { useEffect, useRef } from 'react';

import type { NoticeTone } from '@/shared/models/tone';
import { Message } from '@/shared/ui/message';
import { resultNotKnown, titleAndDetail } from '@/shared/utils/title-and-detail';

export interface NoticeProps {
  /** Names the live region. */
  readonly label: string;
  /**
   * A new id is announced and takes focus, even with the same text. The text of an answer starts
   * with a few words that become its first line. A `warning` is a result that is not known.
   */
  readonly notice: {
    readonly id: number;
    readonly tone: NoticeTone;
    readonly text: string;
    /** While sending: the likely answer without its first line. */
    readonly roomFor?: string | undefined;
  } | null;
}

const partsOf = ({ tone, text }: NonNullable<NoticeProps['notice']>) => {
  if (tone === 'sending') return { title: text };
  return tone === 'warning' ? resultNotKnown(text) : titleAndDetail(text);
};

/** A live region for the answer to a command. It stays mounted, so the first answer is announced. */
export function Notice({ label, notice }: NoticeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const id = notice?.id;

  useEffect(() => {
    if (id !== undefined) ref.current?.focus();
  }, [id]);

  return (
    <Message
      tone={notice?.tone ?? null}
      {...(notice === null ? {} : partsOf(notice))}
      {...(notice?.roomFor === undefined ? {} : { roomFor: notice.roomFor })}
      className={
        notice?.tone === 'sending'
          ? 'has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus'
          : 'has-focus:outline-3 has-focus:outline-offset-2 has-focus:outline-focus'
      }
      live={{
        ref,
        tabIndex: -1,
        role: 'status',
        'aria-label': label,
        className: notice === null ? 'sr-only' : 'outline-none',
      }}
    />
  );
}
