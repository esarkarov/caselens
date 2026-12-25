import type * as defs from '@caselens/catalog';
import type { ActionRef } from '@caselens/contracts';
import {
  useCallback,
  useId,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from 'react';

import { useHost, useStore } from '../context';
import { passageAnchor, showPassage, warningIds } from '../passages';
import type { NodeProps, PropsOf } from '../registry';
import { Authored } from './authorship';
import { BOX, BUTTON, INPUT, MARKED_LINK, cx } from './styles';
import { unbroken } from './unbroken';
import { useAsync, type AsyncState } from './use-async';
import { useReadOnlyHost } from './use-read-only-host';
import { useSent } from './use-sent';

type ApprovalProps = PropsOf<typeof defs.ApprovalCard>;

const WAITING = 'Wait for the answer.';

/**
 * The first warning of the view, right above the buttons of every action, so that none stands
 * without it wherever the agent placed the warning.
 */
function WarningLink() {
  const store = useStore();
  // A string, so that a state write that changes no warning renders nothing.
  const select = useCallback(() => warningIds(store.get()).join(' '), [store]);
  const joined = useSyncExternalStore(store.subscribe, select, select);
  if (joined === '') return null;
  const ids = joined.split(' ');
  const [first = ''] = ids;
  const one = ids.length === 1;
  return (
    <p className="text-body text-ink">
      <a
        href={`#${passageAnchor(first)}`}
        className={MARKED_LINK}
        onClick={(event: MouseEvent) => {
          event.preventDefault();
          showPassage(first);
        }}
      >
        {one ? '1 warning in this view.' : `${String(ids.length)} warnings in this view.`}
      </a>{' '}
      {one ? 'Read it before you decide.' : 'Read them before you decide.'}
    </p>
  );
}

interface CardButtonProps {
  readonly look: keyof typeof BUTTON;
  /** Why the button can't be used now; it stays focusable and the words are tied to it. */
  readonly reason: string | null;
  readonly id?: string;
  readonly labelledBy?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

function CardButton({
  look,
  reason,
  id,
  labelledBy,
  describedBy,
  onClick,
  children,
}: CardButtonProps) {
  const reasonId = useId();
  const described = [describedBy, reason === null ? undefined : reasonId]
    .filter((value) => value !== undefined)
    .join(' ');
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        id={id}
        className={BUTTON[look]}
        aria-disabled={reason === null ? undefined : true}
        aria-labelledby={labelledBy}
        aria-describedby={described === '' ? undefined : described}
        onClick={reason === null ? onClick : undefined}
      >
        {children}
      </button>
      {reason !== null && (
        <p id={reasonId} className="text-label text-muted">
          {reason}
        </p>
      )}
    </div>
  );
}

/**
 * What the server would do. While the host describes the same action once more, the card keeps the
 * text it has, so nothing moves; `load` is new each time the host asks for that.
 */
function useEffectText(action: ActionRef) {
  const { describeAction } = useHost();
  const load = useCallback(() => describeAction(action), [describeAction, action]);
  const latest = useAsync(load);
  const [known, setKnown] = useState<{
    readonly action: ActionRef;
    readonly effect: AsyncState<string | null>;
  } | null>(null);
  if (latest.status !== 'loading' && known?.effect !== latest) setKnown({ action, effect: latest });
  const kept = known?.action === action && textOf(known.effect) !== null ? known.effect : latest;
  return { load, effect: latest.status === 'loading' ? kept : latest };
}

const textOf = (effect: AsyncState<string | null>): string | null =>
  effect.status === 'success' ? effect.value : null;

/**
 * What the server would do, first and largest in the card. In a read-only host an effect nobody
 * knows is no problem to solve, so nothing is said of it.
 */
function Effect({
  id,
  effect,
  size,
  unavailable,
  readOnly,
}: Readonly<{
  id: string;
  effect: AsyncState<string | null>;
  size: 'text-case-title' | 'text-view-heading';
  unavailable: string;
  readOnly: boolean;
}>) {
  const text = textOf(effect);
  if (readOnly && text === null && effect.status !== 'loading') return null;
  return (
    <div className="flex flex-col gap-1">
      <p
        id={id}
        aria-busy={effect.status === 'loading'}
        className={cx('break-words text-ink', text === null ? 'text-body' : size)}
      >
        {effect.status === 'loading' ? (
          'Loading the effect summary…'
        ) : text === null ? (
          <span className="font-medium text-bad">{unavailable}</span>
        ) : (
          unbroken(text)
        )}
      </p>
      {text !== null && <p className="text-label text-ink2">Effect, written by the server</p>}
    </div>
  );
}

export function ApprovalCard({ props, emit }: NodeProps<ApprovalProps>) {
  const baseId = useId();
  const { action } = props;
  const { load, effect } = useEffectText(action);
  // The host asks for a fresh description (a new `load`) when a click came to nothing.
  const [clicked, setClicked] = useState<typeof load | null>(null);
  const decided = clicked === load;
  const effectText = textOf(effect);
  // The host says once why nothing can be used, so no control gives a reason of its own.
  const [readOnly, cardRef] = useReadOnlyHost();

  return (
    <Authored author="proposed" className="gap-1">
      <section ref={cardRef} aria-labelledby={`${baseId}-title`} className="flex flex-col gap-3">
        <Effect
          id={`${baseId}-effect`}
          effect={effect}
          size="text-case-title"
          unavailable="Effect summary unavailable. Approval stays disabled until the server can describe this action."
          readOnly={readOnly}
        />
        <h3 id={`${baseId}-title`} className="text-passage-heading text-ink">
          {unbroken(props.title)}
        </h3>
        <div className="text-body">
          <p className="text-label font-semibold text-ink">Agent&apos;s reason</p>
          <p className="break-words whitespace-pre-line text-ink2">{unbroken(props.rationale)}</p>
        </div>
        <WarningLink />
        <div className="flex flex-wrap gap-2">
          <CardButton
            look="primary"
            id={`${baseId}-approve`}
            labelledBy={effectText === null ? undefined : `${baseId}-approve ${baseId}-effect`}
            describedBy={readOnly && effectText === null ? undefined : `${baseId}-effect`}
            reason={
              readOnly
                ? null
                : decided
                  ? WAITING
                  : effect.status === 'loading'
                    ? 'The server is describing the effect.'
                    : effectText === null
                      ? 'The server gave no effect to approve.'
                      : null
            }
            onClick={() => {
              setClicked(() => load);
              emit('approve', { actionId: action.actionId, args: action.args });
            }}
          >
            Approve
          </CardButton>
          <CardButton
            look="outline"
            reason={decided ? WAITING : null}
            onClick={() => {
              setClicked(() => load);
              emit('reject', { actionId: action.actionId });
            }}
          >
            Reject
          </CardButton>
        </div>
        <p role="status" className="text-body text-ink2 empty:-mt-3">
          {decided && 'Nothing is done until the result is shown.'}
        </p>
      </section>
    </Authored>
  );
}

const CHANNEL = { email: 'Email', chat: 'Chat', note: 'Internal note' } as const;

export function DraftEditor({ props, emit }: NodeProps<PropsOf<typeof defs.DraftEditor>>) {
  const baseId = useId();
  const { action } = props;
  const body = action.args.body;
  const { effect } = useEffectText(action);
  const effectText = textOf(effect);
  const [draft, setDraft] = useState<{ readonly base: string; readonly text: string } | null>(null);
  const [sent, setSent] = useSent<{ readonly base: string; readonly kind: 'send' | 'revise' }>();
  const [opened, setOpened] = useState<string | null>(null);
  const [readOnly, cardRef] = useReadOnlyHost();
  const text = draft?.base === body ? draft.text : body;
  const edited = text !== body;
  const status = sent?.base === body ? sent.kind : null;
  const reply = action.actionId === 'sendReply';
  // A draft a person has opened or changed never closes again; a new one has not been read yet.
  const open = readOnly || opened === body || draft?.base === body;

  const card = (
    <section
      ref={cardRef}
      aria-labelledby={`${baseId}-title`}
      className={cx('flex flex-col gap-3', !reply && BOX)}
    >
      <Effect
        id={`${baseId}-effect`}
        effect={effect}
        size="text-view-heading"
        unavailable="Effect summary unavailable. Sending stays disabled until the server can describe this draft."
        readOnly={readOnly}
      />
      <h3 id={`${baseId}-title`} className="text-passage-heading text-ink">
        {unbroken(props.title)}
      </h3>
      <p className="text-body text-ink2">Channel: {CHANNEL[props.channel]}</p>
      {!open && (
        <button
          type="button"
          aria-expanded={false}
          aria-controls={`${baseId}-draft`}
          className={cx(BUTTON.outline, 'w-fit @min-[440px]/surface:hidden')}
          onClick={() => {
            setOpened(body);
            // The button is gone after this click, so the focus goes to what it opened.
            setTimeout(() => {
              document.getElementById(`${baseId}-text`)?.focus();
            });
          }}
        >
          Read and edit the draft
        </button>
      )}
      <div
        id={`${baseId}-draft`}
        className={cx('flex flex-col gap-3', !open && '@max-[440px]/surface:hidden')}
      >
        <label htmlFor={`${baseId}-text`} className="text-label font-semibold text-ink">
          Draft text
        </label>
        <textarea
          id={`${baseId}-text`}
          rows={8}
          maxLength={4000}
          value={text}
          data-unsent-reply={reply && edited ? '' : undefined}
          aria-describedby={readOnly ? undefined : `${baseId}-hint`}
          onChange={(event) => {
            setDraft({ base: body, text: event.target.value });
          }}
          className={cx(INPUT, 'w-full')}
        />
        {!readOnly && (
          <p id={`${baseId}-hint`} className="text-body text-ink2">
            {edited
              ? 'You changed the draft. Ask the agent to revise it first, so the text sent for approval is the text you read.'
              : 'Sending asks the server for approval. Nothing is sent from the browser.'}
          </p>
        )}
        <WarningLink />
        <div className="flex flex-wrap gap-2">
          <CardButton
            look="outline"
            reason={
              readOnly
                ? null
                : !edited
                  ? 'Change the draft first.'
                  : text.trim() === ''
                    ? 'The draft is empty.'
                    : null
            }
            onClick={() => {
              setSent({ base: body, kind: 'revise' });
              emit('revise', { body: text });
            }}
          >
            Request revision
          </CardButton>
          <CardButton
            look="primary"
            describedBy={readOnly && effectText === null ? undefined : `${baseId}-effect`}
            reason={
              readOnly
                ? null
                : edited
                  ? 'Request a revision first.'
                  : status === 'send'
                    ? WAITING
                    : effect.status === 'loading'
                      ? 'The server is describing the effect.'
                      : effectText === null
                        ? 'The server gave no effect to send.'
                        : null
            }
            onClick={() => {
              setSent({ base: body, kind: 'send' });
              emit('send', { actionId: action.actionId, args: { body } });
            }}
          >
            Send for approval
          </CardButton>
        </div>
        <p role="status" className="text-body text-ink2 empty:-mt-3">
          {status === 'send' && 'Sent for approval.'}
          {status === 'revise' && 'Revision requested from the agent.'}
        </p>
      </div>
    </section>
  );

  return reply ? (
    <Authored author="drafted" withdrawn={edited} className="gap-1">
      {card}
    </Authored>
  ) : (
    card
  );
}
