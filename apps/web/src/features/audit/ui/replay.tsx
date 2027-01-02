'use client';

import type { ActionRecord, LogEntry, Message as CaseMessage } from '@caselens/contracts';
import { Info } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { useMinWidth } from '@/shared/hooks/use-min-width';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Message } from '@/shared/ui/message';
import { TabList } from '@/shared/ui/tab-list';
import { unbroken } from '@/shared/ui/unbroken';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import type { TimelineStep } from '../models/timeline-step';
import { actorWords } from '../utils/actor-words';
import { groupByRun } from '../utils/run-groups';
import { stepAddress, stepIn } from '../utils/step-address';
import { ReplayedView, type Summarized } from './replayed-view';
import { RunSteps } from './run-steps';

/** These classes give the replay its size; the skeleton uses the same ones. */
export const REPLAY_BANNER =
  'flex items-start gap-2 rounded-control border-[1.5px] border-field bg-pane p-3 text-body text-ink max-lg:text-label';
export const REPLAY_COLUMNS = 'grid grid-cols-1 gap-8 lg:grid-cols-[24rem_minmax(0,1fr)]';

const TABS = [
  { key: 'steps', label: 'Steps' },
  { key: 'view', label: 'View' },
] as const;

type Tab = (typeof TABS)[number]['key'];

export interface ReplayProps {
  readonly sessionId: string;
  readonly entries: readonly LogEntry[];
  /** False while later parts of the log are still to be loaded. */
  readonly complete: boolean;
  readonly steps: readonly TimelineStep[];
  readonly actions: readonly Summarized[];
  readonly records: readonly ActionRecord[];
  /** The messages of the case, or null when they could not be read. */
  readonly messages: readonly CaseMessage[] | null;
}

/** Keeps the chosen step inside the part of the list that is on screen, without moving the page. */
function showChosen(pane: HTMLElement | null) {
  const chosen = pane?.querySelector('[aria-current=step]')?.closest('li');
  if (!pane || !chosen) return;
  const frame = pane.getBoundingClientRect();
  const row = chosen.getBoundingClientRect();
  if (row.top < frame.top) pane.scrollTop -= frame.top - row.top;
  else if (row.bottom > frame.bottom) pane.scrollTop += row.bottom - frame.bottom;
}

export function Replay({
  sessionId,
  entries,
  complete,
  steps,
  actions,
  records,
  messages,
}: ReplayProps) {
  const asked = stepIn(useSearchParams());
  const wide = useMinWidth('64rem');
  const [tab, setTab] = useState<Tab>(asked === null ? 'steps' : 'view');
  const id = useId();
  const bannerId = `${id}-banner`;
  const pane = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const focusStatus = useRef(false);
  const groups = useMemo(
    () => groupByRun(steps, entries, messages ?? []),
    [steps, entries, messages],
  );

  // Kept from the first render, so a later part of the log does not move the replay.
  const [start] = useState(() => groups.at(-1)?.steps[0]?.id);
  const indexOf = (stepId: string | null | undefined) =>
    steps.findIndex((candidate) => candidate.id === stepId);
  const found = indexOf(asked);
  const selected = found >= 0 ? found : Math.max(0, indexOf(start));
  const step = steps[selected];
  const chosenId = step?.id;

  useEffect(() => {
    showChosen(pane.current);
  }, [chosenId]);

  // On a phone the list, and the button in it, give way to the view, which takes the focus.
  useEffect(() => {
    if (!focusStatus.current) return;
    focusStatus.current = false;
    status.current?.focus();
  });

  if (!step) return null;

  // The browser's own history: Next.js follows it, and nothing is asked of its server.
  const go = (target: TimelineStep | undefined) => {
    if (target && target.id !== asked) {
      window.history.pushState(null, '', stepAddress(target.id));
    }
  };
  const choose = (stepId: string) => {
    go(steps.find((candidate) => candidate.id === stepId));
    if (wide) return;
    focusStatus.current = true;
    setTab('view');
  };

  const before = steps.findLast((candidate, at) => at < selected && candidate.byPerson);
  const after = steps.find((candidate, at) => at > selected && candidate.byPerson);
  const decisions = steps.slice(0, selected + 1).filter((past) => past.decision);
  const shown = (of: Tab) => wide || tab === of;
  const panel = (of: Tab) =>
    wide
      ? { 'aria-labelledby': `${id}-${of}-heading` }
      : { role: 'tabpanel', 'aria-labelledby': `${id}-${of}-tab`, hidden: !shown(of) };

  return (
    <div className="flex flex-col gap-5">
      <p
        id={bannerId}
        data-replay-banner=""
        className={cn(REPLAY_BANNER, 'sticky top-0 z-10 max-lg:top-14')}
      >
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink2" strokeWidth={1.7} />
        <span>Read-only replay. You see the case view as it was. Nothing here can be sent.</span>
      </p>
      {asked !== null && found < 0 ? (
        <Message
          tone="progress"
          {...titleAndDetail(
            complete
              ? 'The step in the address is not in this log, so another step is shown.'
              : 'The step in the address is not in the loaded part of the log, so another step is shown. Load more of the log to reach it.',
          )}
          live={{ role: 'alert' }}
        />
      ) : null}
      {wide ? null : (
        <TabList
          label="Replay parts"
          tabs={TABS}
          selected={tab}
          tabId={(of) => `${id}-${of}-tab`}
          panelId={(of) => `${id}-${of}`}
          onSelect={setTab}
        />
      )}
      <div className={REPLAY_COLUMNS}>
        <section
          id={`${id}-steps`}
          {...panel('steps')}
          className="flex flex-col gap-3 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)]"
        >
          <h2 id={`${id}-steps-heading`} className="text-view-heading">
            What happened
          </h2>
          <p className="text-body text-ink2">
            Recorded by the server, in order. Select a step to see the case as it was then.
          </p>
          <div ref={pane} className="flex flex-col gap-4 lg:overflow-y-auto lg:p-1.5">
            <RunSteps
              groups={groups}
              chosen={step.id}
              questionsRead={messages !== null}
              onChoose={choose}
            />
          </div>
        </section>
        <section id={`${id}-view`} {...panel('view')} className="flex min-w-0 flex-col gap-4">
          <h2 id={`${id}-view-heading`} className="text-view-heading">
            Replay
          </h2>
          {/* `aria-disabled` keeps the focus on a button that has reached the end. */}
          <div role="group" aria-label="Replay controls" className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="small"
                aria-disabled={selected === 0}
                onClick={() => {
                  go(steps[selected - 1]);
                }}
              >
                Previous step
              </Button>
              <Button
                variant="outline"
                size="small"
                aria-disabled={selected === steps.length - 1}
                onClick={() => {
                  go(steps[selected + 1]);
                }}
              >
                Next step
              </Button>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="small"
                  aria-disabled={before === undefined}
                  aria-describedby={before ? undefined : `${id}-no-earlier`}
                  onClick={() => {
                    go(before);
                  }}
                >
                  Previous decision
                </Button>
                <Button
                  variant="outline"
                  size="small"
                  aria-disabled={after === undefined}
                  aria-describedby={after ? undefined : `${id}-no-later`}
                  onClick={() => {
                    go(after);
                  }}
                >
                  Next decision
                </Button>
              </div>
              {before ? null : (
                <p id={`${id}-no-earlier`} className="text-label text-muted">
                  No person decided anything earlier.
                </p>
              )}
              {after ? null : (
                <p id={`${id}-no-later`} className="text-label text-muted">
                  {complete
                    ? 'No person decided anything later.'
                    : 'No later decision in the loaded part of the log.'}
                </p>
              )}
            </div>
          </div>
          <p
            ref={status}
            tabIndex={-1}
            role="status"
            aria-label="Current step"
            className={`text-body wrap-anywhere ${FOCUS_RING_ANY}`}
          >
            {unbroken(
              `Step ${String(selected + 1)} of ${String(steps.length)}: ${actorWords(step.actor)}. ${step.what}.`,
            )}
          </p>
          <section aria-labelledby={`${id}-seen`} className="flex flex-col gap-3">
            <h3 id={`${id}-seen`} className="text-passage-heading">
              What the case view showed
            </h3>
            <ReplayedView
              sessionId={sessionId}
              entries={entries}
              seq={step.seq}
              actions={actions}
              records={records}
              reasonId={bannerId}
            />
          </section>
          <section aria-labelledby={`${id}-decided`} className="flex flex-col gap-2 text-body">
            <h3 id={`${id}-decided`} className="text-passage-heading">
              What the server had decided by then
            </h3>
            {decisions.length === 0 ? (
              <p className="text-ink2">No action had been requested.</p>
            ) : (
              <ul aria-label="Decisions so far" className="flex flex-col gap-1">
                {decisions.map((decision) => (
                  <li key={decision.id}>
                    {unbroken(`${actorWords(decision.actor)}: ${decision.what}`)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </section>
      </div>
    </div>
  );
}
