'use client';

import { useId, useState } from 'react';

import { AUTHOR_LABELS } from '@/entities/session/rules';
import { cn } from '@/shared/ui/cn';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { unbroken } from '@/shared/ui/unbroken';

import type { Actor, TimelineStep } from '../case-timeline';
import type { RunGroup } from '../run-groups';
import { Timestamp } from './timestamp';

export function actorWords(actor: Actor): string {
  switch (actor.kind) {
    case 'user':
      return actor.name === null ? 'A person' : `${actor.name} (person)`;
    case 'agent':
    case 'caselens':
    case 'unknown':
      return AUTHOR_LABELS[actor.kind];
    case 'system':
      return 'System';
  }
}

/** Design system section 6: the line says who, beside the words that say it too. */
const MARGINS: Readonly<Record<Actor['kind'], string>> = {
  agent: 'border-l-3 border-dotted border-ink2 pl-3',
  caselens: 'border-l-3 border-dashed border-ink2 pl-3',
  system: 'border-l-3 border-solid border-ink2 pl-3',
  user: 'border-l-5 border-solid border-accent pl-2.5',
  unknown: 'border-l-3 border-transparent pl-3',
};

function quoteCaption(actor: Actor): string {
  switch (actor.kind) {
    case 'caselens':
      return 'Written by CaseLens:';
    case 'agent':
      return 'Written by the agent, not checked by the server:';
    case 'unknown':
    case 'user':
    case 'system':
      return 'The log does not say who wrote this:';
  }
}

interface StepProps {
  readonly step: TimelineStep;
  readonly chosen: boolean;
  readonly onChoose: (id: string) => void;
}

const Step = ({ step, chosen, onChoose }: StepProps) => (
  <li className={cn('py-1.5', chosen && 'bg-pane')}>
    <div className={cn('flex flex-col gap-1 py-1 pr-2', MARGINS[step.actor.kind])}>
      <span className="text-label text-ink2">
        <Timestamp at={step.at} /> · {actorWords(step.actor)}
      </span>
      <button
        type="button"
        aria-current={chosen ? 'step' : undefined}
        className={`text-left wrap-anywhere underline-offset-4 hover:underline aria-[current=step]:font-semibold ${FOCUS_RING}`}
        onClick={() => {
          onChoose(step.id);
        }}
      >
        {unbroken(step.what)}
      </button>
      {chosen ? (
        <span aria-hidden="true" className="text-detail font-semibold text-accent">
          ▶ Shown in the replay
        </span>
      ) : null}
      {step.quote === null ? null : (
        <figure>
          <figcaption className="text-label text-ink2">{quoteCaption(step.actor)}</figcaption>
          <blockquote className="break-words whitespace-pre-line">
            {unbroken(step.quote)}
          </blockquote>
        </figure>
      )}
    </div>
  </li>
);

interface GroupProps {
  readonly group: RunGroup;
  /** Names the list of steps; with one run only, it is just "Steps". */
  readonly listName: string;
  readonly chosen: string;
  readonly open: boolean;
  readonly questionsRead: boolean;
  readonly onToggle: () => void;
  readonly onChoose: (id: string) => void;
}

function Group({ group, listName, chosen, open, questionsRead, onToggle, onChoose }: GroupProps) {
  const listId = useId();
  const [first] = group.steps;
  return (
    <section aria-label={group.name} className="flex flex-col gap-1 border-t border-line pt-3">
      <h3 className="text-passage-heading">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          className={`flex w-full items-baseline gap-2 text-left underline-offset-4 hover:underline ${FOCUS_RING}`}
          onClick={onToggle}
        >
          <span aria-hidden="true">{open ? '▾' : '▸'}</span>
          {group.name}
        </button>
      </h3>
      {group.runId === null ? null : (
        <p className="border-l-5 border-accent pl-2.5 text-body font-semibold wrap-anywhere whitespace-pre-line">
          {group.question === null ? (
            <span className="font-normal text-ink2">
              {questionsRead ? 'Its question was not found.' : 'Its question could not be loaded.'}
            </span>
          ) : (
            unbroken(group.question)
          )}
        </p>
      )}
      <p className="text-label text-ink2">
        {first === undefined ? null : <Timestamp at={first.at} />}
        {group.runId === null
          ? null
          : ` · ${group.result ?? 'No end in the loaded part of the log'}`}
      </p>
      <div id={listId} hidden={!open}>
        {open ? (
          <ol aria-label={listName} className="flex flex-col divide-y divide-line text-body">
            {group.steps.map((step) => (
              <Step key={step.id} step={step} chosen={step.id === chosen} onChoose={onChoose} />
            ))}
          </ol>
        ) : null}
      </div>
    </section>
  );
}

export interface RunStepsProps {
  readonly groups: readonly RunGroup[];
  /** The id of the chosen step. */
  readonly chosen: string;
  readonly questionsRead: boolean;
  readonly onChoose: (id: string) => void;
}

/** The steps under their runs. The newest run and the one with the chosen step are open. */
export function RunSteps({ groups, chosen, questionsRead, onChoose }: RunStepsProps) {
  /** What the person opened or closed, until another step is chosen. */
  const [toggled, setToggled] = useState<{
    readonly chosen: string;
    readonly open: ReadonlyMap<string, boolean>;
  }>({ chosen, open: new Map() });
  const chosenGroup = groups.find(({ steps }) => steps.some(({ id }) => id === chosen));

  return groups.map((group, index) => {
    const own = toggled.open.get(group.name);
    const hasChosen = group === chosenGroup;
    const open =
      hasChosen && toggled.chosen !== chosen
        ? true
        : (own ?? (hasChosen || index === groups.length - 1));
    return (
      <Group
        key={group.name}
        group={group}
        listName={groups.length === 1 ? 'Steps' : `Steps, ${group.name}`}
        chosen={chosen}
        open={open}
        questionsRead={questionsRead}
        onToggle={() => {
          setToggled({ chosen, open: new Map(toggled.open).set(group.name, !open) });
        }}
        onChoose={onChoose}
      />
    );
  });
}
