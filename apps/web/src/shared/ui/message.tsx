import { CircleCheck, Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

import type { NoticeTone, Tone } from '@/shared/models/tone';
import { cn } from '@/shared/ui/cn';
import { Spinner } from '@/shared/ui/spinner';
import { unbroken } from '@/shared/ui/unbroken';

interface Look {
  readonly box: string;
  readonly icon: LucideIcon;
  readonly ink: string;
  readonly word: string;
  /** Drawn again on top: this icon has its shape last, which covers the mark once it is filled. */
  readonly mark?: string;
}

/**
 * Four kinds, told apart without colour: by the shape of the icon, filled where something is wrong,
 * and by the weight of the frame. A warning has the heaviest frame and never the yellow marker,
 * which is for what a person must decide. Frame and padding add up to the same in every kind.
 */
const LOOKS: Readonly<Record<Tone, Look>> = {
  success: {
    box: 'border-[1.5px] border-ok bg-sheet p-3',
    icon: CircleCheck,
    ink: 'text-ok',
    word: 'Success',
  },
  progress: {
    box: 'border-[1.5px] border-field bg-pane p-3',
    icon: Info,
    ink: 'text-ink2',
    word: 'Information',
  },
  warning: {
    box: 'border-3 border-ink bg-pane p-[10.5px]',
    icon: TriangleAlert,
    ink: 'fill-ink text-pane',
    word: 'Warning',
  },
  problem: {
    box: 'border-2 border-bad bg-sheet p-[11.5px]',
    icon: OctagonAlert,
    ink: 'fill-bad text-sheet',
    word: 'Error',
    mark: 'M12 8v4M12 16h.01',
  },
};

export interface MessageProps {
  /** `null` hides the box and keeps the live region in the page, as a waiting one needs. */
  readonly tone: NoticeTone | null;
  /** What happened: the bold first line, or the only one. */
  readonly title?: string;
  readonly detail?: ReactNode;
  /** Names the kind more exactly than the tone does, such as a lock. */
  readonly icon?: LucideIcon;
  /** What the person can do about it, beside or below the text. */
  readonly action?: ReactNode;
  /** While sending: the second line of the likely answer, so that nothing moves when it comes. */
  readonly roomFor?: string;
  readonly className?: string;
  /** The role that announces the text, and what else its element needs. */
  readonly live?: ComponentProps<'div'>;
}

const breakable = (text: ReactNode) => (typeof text === 'string' ? unbroken(text) : text);

/** The mark after a first line is heard and not seen once a second line follows. */
function Title({ children, alone }: Readonly<{ children: string; alone: boolean }>) {
  const mark = alone ? null : /[.:]$/.exec(children)?.[0];
  return (
    <span className={cn('font-bold', !alone && 'block')}>
      {unbroken(mark ? children.slice(0, -1) : children)}
      {mark ? <span className="sr-only">{mark}</span> : null}
    </span>
  );
}

/** A message beside the thing it is about, or the quiet line that waits for one. */
export function Message({
  tone,
  title,
  detail,
  icon,
  action,
  roomFor,
  className,
  live,
}: MessageProps) {
  const look = tone === null || tone === 'sending' ? null : LOOKS[tone];
  const Icon = icon ?? look?.icon;
  return (
    <div
      className={
        tone === null
          ? 'sr-only'
          : cn(
              'rounded-control text-body text-ink',
              look?.box ?? 'border-[1.5px] border-transparent p-3 text-ink2',
              className,
            )
      }
    >
      <div className="ml-7.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <div className="relative min-w-0">
          {/* As high as the first line, so that it stays beside it, also next to a higher button. */}
          {tone === null ? null : (
            <span className="absolute top-0 -left-7.5 flex h-lh items-center">
              {look === null || Icon === undefined ? (
                <Spinner size="large" />
              ) : (
                <Icon aria-hidden="true" className={cn('size-5', look.ink)} strokeWidth={1.7}>
                  {icon === undefined && look.mark !== undefined ? <path d={look.mark} /> : null}
                </Icon>
              )}
            </span>
          )}
          {/* A new element when the text starts to be announced, or it would not be heard. */}
          <div
            key={live?.role ?? 'silent'}
            {...live}
            data-room-for={roomFor}
            className={cn(
              'min-w-0 wrap-break-word',
              roomFor !== undefined &&
                'grid *:[grid-area:1/1] after:invisible after:pt-[1lh] after:content-[attr(data-room-for)] after:[grid-area:1/1]',
              live?.className,
            )}
          >
            {look === null ? null : (
              <>
                <span className="sr-only">{look.word}:</span>{' '}
              </>
            )}
            {title === undefined ? null : tone === 'sending' ? (
              <span>{unbroken(title)}</span>
            ) : (
              <Title alone={detail === undefined}>{title}</Title>
            )}
            {detail === undefined ? null : (
              <>
                {' '}
                {/* In a narrow `@container/message` it also takes the room below the icon. */}
                <span className="block first-letter:uppercase @max-[16rem]/message:-ml-7.5">
                  {breakable(detail)}
                </span>
              </>
            )}
          </div>
        </div>
        {action}
      </div>
    </div>
  );
}
