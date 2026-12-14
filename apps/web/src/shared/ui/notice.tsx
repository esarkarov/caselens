'use client';

import { useEffect, useRef } from 'react';

export type Tone = 'success' | 'progress' | 'problem';

const TONES: Readonly<Record<Tone, string>> = {
  success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  progress: 'border-sky-300 bg-sky-50 text-sky-950',
  problem: 'border-amber-300 bg-amber-50 text-amber-950',
};

export interface NoticeProps {
  /** Names the live region. */
  readonly label: string;
  /** A new id is announced and takes focus, even with the same text. */
  readonly notice: { readonly id: number; readonly tone: Tone; readonly text: string } | null;
}

/** A live region for the answer to a command. It stays mounted, so the first answer is announced. */
export function Notice({ label, notice }: NoticeProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = notice?.id;

  useEffect(() => {
    if (id !== undefined) ref.current?.focus();
  }, [id]);

  return (
    <p
      ref={ref}
      tabIndex={-1}
      role="status"
      aria-label={label}
      className={
        notice === null
          ? 'sr-only'
          : `rounded-md border p-3 text-sm focus:outline-2 focus:outline-offset-2 focus:outline-teal-800 ${TONES[notice.tone]}`
      }
    >
      {notice?.text}
    </p>
  );
}
