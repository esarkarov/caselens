'use client';

import { CircleAlert, CircleCheck, Info, type LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';

import type { Tone } from '@/shared/models/tone';
import { cn } from '@/shared/ui/cn';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { unbroken } from '@/shared/ui/unbroken';

/** The icon only helps to tell notices apart; the words carry the meaning. */
const TONES: Readonly<
  Record<Tone, { readonly box: string; readonly icon: LucideIcon; readonly ink: string }>
> = {
  success: { box: 'border-ok bg-sheet', icon: CircleCheck, ink: 'text-ok' },
  progress: { box: 'border-field bg-pane', icon: Info, ink: 'text-ink2' },
  problem: { box: 'border-bad bg-sheet', icon: CircleAlert, ink: 'text-bad' },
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

  const tone = notice === null ? null : TONES[notice.tone];
  const Icon = tone?.icon;
  return (
    <p
      ref={ref}
      tabIndex={-1}
      role="status"
      aria-label={label}
      className={
        tone === null
          ? 'sr-only'
          : cn(
              'flex items-start gap-2 rounded-control border-[1.5px] p-3 text-body text-ink',
              tone.box,
              FOCUS_RING_ANY,
            )
      }
    >
      {Icon === undefined ? null : (
        <Icon
          aria-hidden="true"
          className={cn('mt-0.5 size-4 shrink-0', tone?.ink)}
          strokeWidth={1.7}
        />
      )}
      {notice === null ? null : (
        <span className="min-w-0 wrap-break-word">{unbroken(notice.text)}</span>
      )}
    </p>
  );
}
