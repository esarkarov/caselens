'use client';

import type { Message as CaseMessage, SequencedEvent } from '@caselens/contracts';
import type { SessionState } from '@caselens/renderer';
import type { ReactNode } from 'react';

import { AUTHOR_LABELS, type Author } from '@/entities/session/rules';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { Message } from '@/shared/ui/message';
import { unbroken } from '@/shared/ui/unbroken';
import { resultNotKnown, titleAndDetail } from '@/shared/utils/title-and-detail';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import type { RunCommands } from '../hooks/use-run-commands';
import { withoutBoldMarks } from '../utils/bold-marks';
import { viewChangeOf } from '../utils/run-activity';
import { isActiveRun } from '../utils/run-status';
import { PartHeading } from './part-heading';
import { QuestionForm } from './question-form';

const OUTCOMES = { running: 'running', ok: 'done', failed: 'failed' } as const;

const Disclosure = ({ label, children }: Readonly<{ label: string; children: ReactNode }>) => (
  <details>
    <summary
      className={`cursor-pointer rounded-control leading-6 font-semibold text-accent underline-offset-4 hover:underline ${FOCUS_RING}`}
    >
      {label}
    </summary>
    <div className="flex flex-col gap-2 pt-2">{children}</div>
  </details>
);

const Sentence = ({ author, children }: Readonly<{ author: string; children: string }>) => (
  <div>
    <p className="text-label font-semibold text-ink2">{author}</p>
    <p className="break-words whitespace-pre-line">{unbroken(withoutBoldMarks(children))}</p>
  </div>
);

const Questions = ({ messages }: Readonly<{ messages: readonly CaseMessage[] }>) =>
  messages.map((message) => (
    <p
      key={message.id}
      className="border-l-4 border-accent pl-2.5 font-semibold break-words whitespace-pre-line"
    >
      {unbroken(message.content)}
    </p>
  ));

function TechnicalDetails({
  run,
  tools,
}: Readonly<{ run: NonNullable<SessionState['run']>; tools: SessionState['tools'] }>) {
  return (
    <Disclosure label="Technical details">
      <dl className="font-mono text-detail break-words">
        <dt className="font-medium">Run</dt>
        <dd>{run.id}</dd>
        <dt className="font-medium">Phase</dt>
        <dd>{run.phase ?? 'none'}</dd>
        {run.errorCode === null ? null : (
          <>
            <dt className="font-medium">Error code</dt>
            <dd>{run.errorCode}</dd>
          </>
        )}
      </dl>
      <ul aria-label="Tool list" className="flex flex-col gap-1 text-detail">
        {tools.map((tool) => (
          <li key={tool.seq} data-seq={tool.seq} className="break-words">
            <span className="font-mono">{tool.tool}</span> · {OUTCOMES[tool.outcome]}
            {tool.summary === null ? null : <span> · {unbroken(tool.summary)}</span>}
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

interface LatestRunProps {
  readonly session: SessionState;
  readonly run: NonNullable<SessionState['run']>;
  readonly runEvents: readonly SequencedEvent[];
  readonly authors: ReadonlyMap<number, Author>;
  readonly messages: readonly CaseMessage[];
  readonly commands: RunCommands;
}

function LatestRun({ session, run, runEvents, authors, messages, commands }: LatestRunProps) {
  const active = isActiveRun(run.status);
  const interrupted = run.status === 'interrupted';
  const replies = messages.filter(({ role }) => role === 'agent');
  const reply = replies.at(-1);
  const lastNote = session.texts.at(-1);
  // A run's reply is stored from its last note, so the note is not shown a second time.
  const repeated = reply !== undefined && lastNote?.text.trim() === reply.content.trim();
  const notes = repeated ? session.texts.slice(0, -1) : session.texts;
  const lastEvent = runEvents.at(-1);
  const replyAuthor = (lastEvent && authors.get(lastEvent.seq)) ?? 'unknown';
  const viewChange = viewChangeOf(runEvents);
  const current = active ? session.phases.at(-1) : undefined;

  return (
    <div className="flex flex-col gap-3">
      <Questions messages={messages.filter(({ role }) => role === 'user')} />
      {session.phases.length === 0 ? null : (
        <ol aria-label="Phase list" className="flex flex-col gap-1">
          {session.phases.map((phase) => (
            <li
              key={phase.seq}
              data-seq={phase.seq}
              aria-current={phase === current ? 'step' : undefined}
              className="flex items-baseline gap-2 text-ink2 aria-[current=step]:font-semibold aria-[current=step]:text-ink"
            >
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full border ${phase === current ? 'border-accent bg-accent' : 'border-ink2 bg-ink2'}`}
              />
              <span>
                {phase.label}
                {phase === current ? ' (now)' : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {viewChange === null ? null : <p className="text-ink2">{viewChange}.</p>}
      {active || interrupted ? (
        <div className="flex flex-wrap gap-2">
          {interrupted ? (
            <Button
              size="small"
              pending={commands.retrying}
              pendingWords="Retrying…"
              onClick={commands.retry}
            >
              Retry run
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="small"
            pending={commands.cancelling}
            pendingWords="Cancelling…"
            onClick={commands.cancel}
          >
            Cancel run
          </Button>
        </div>
      ) : null}
      {reply === undefined ? null : (
        <Sentence author={AUTHOR_LABELS[replyAuthor]}>{reply.content}</Sentence>
      )}
      {notes.length === 0 ? null : (
        <Disclosure label="Notes while working">
          {notes.map((note) => (
            <Sentence key={note.seq} author={AUTHOR_LABELS[authors.get(note.seq) ?? 'unknown']}>
              {note.text}
            </Sentence>
          ))}
        </Disclosure>
      )}
      <TechnicalDetails run={run} tools={session.tools} />
    </div>
  );
}

/** The messages of each run, the newest run first. */
function byRun(messages: readonly CaseMessage[]): readonly (readonly CaseMessage[])[] {
  const runs = new Map<string, CaseMessage[]>();
  for (const message of messages) {
    const key = message.runId ?? message.id;
    runs.set(key, [...(runs.get(key) ?? []), message]);
  }
  return [...runs.values()].reverse();
}

export interface ActivityPaneProps {
  readonly session: SessionState;
  readonly runEvents: readonly SequencedEvent[];
  readonly authors: ReadonlyMap<number, Author>;
  readonly messages: readonly CaseMessage[];
  readonly commands: RunCommands;
}

export function ActivityPane({
  session,
  runEvents,
  authors,
  messages,
  commands,
}: ActivityPaneProps) {
  const { run } = session;
  const earlier = byRun(messages.filter(({ runId }) => runId === null || runId !== run?.id));

  return (
    <>
      <QuestionForm
        busy={isActiveRun(run?.status)}
        starting={commands.starting}
        onAsk={commands.start}
      />
      {commands.failure === null ? null : (
        <Message
          tone={commands.failureTone}
          {...(commands.failureTone === 'warning' ? resultNotKnown : titleAndDetail)(
            commands.failure,
          )}
          className="@container/message mt-3"
          live={{ role: 'alert' }}
        />
      )}
      {run === null ? null : (
        <section aria-label="Latest run">
          <PartHeading>Latest run</PartHeading>
          <LatestRun
            session={session}
            run={run}
            runEvents={runEvents}
            authors={authors}
            messages={messages.filter(({ runId }) => runId === run.id)}
            commands={commands}
          />
        </section>
      )}
      {earlier.length === 0 ? null : (
        <div className="mt-5 border-t border-line pt-3">
          <Disclosure label="Earlier runs">
            <ul aria-label="Earlier runs" className="flex flex-col divide-y divide-line">
              {earlier.map(([first, ...rest]) =>
                first === undefined ? null : (
                  <li key={first.id} className="flex flex-col gap-2 py-3">
                    <p className="text-label text-ink2">{formatUtcDateTime(first.createdAt)}</p>
                    <Questions messages={[first, ...rest].filter(({ role }) => role === 'user')} />
                    {[first, ...rest]
                      .filter(({ role }) => role === 'agent')
                      .map((message) => (
                        // A snapshot carries no events of earlier runs, so nothing proves the author.
                        <Sentence key={message.id} author={AUTHOR_LABELS.unknown}>
                          {message.content}
                        </Sentence>
                      ))}
                  </li>
                ),
              )}
            </ul>
          </Disclosure>
        </div>
      )}
    </>
  );
}
