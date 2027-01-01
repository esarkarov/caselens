import type * as defs from '@caselens/catalog';
import type { ActionRef } from '@caselens/contracts';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import { useHost, useStore, type RendererHost } from '../context';
import { passageAnchor, showPassage, warningIds } from '../passages';
import type { NodeProps, PropsOf } from '../registry';
import { Authored } from './authorship';
import { Line, Shape } from './skeleton';
import { BOX, BUTTON, FOCUS_RING, INPUT, MARKED_LINK, cx } from './styles';
import { unbroken } from './unbroken';
import { useAsync, type AsyncState } from './use-async';
import { useReadOnlyHost } from './use-read-only-host';
import { LOCKED, useSent } from './use-sent';

type ApprovalProps = PropsOf<typeof defs.ApprovalCard>;

const DESCRIBING = 'The server is describing the effect.';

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

interface CardButton {
  readonly label: string;
  readonly look: keyof typeof BUTTON;
  /** Why the button can't be used now; it stays focusable and the words are tied to it. */
  readonly reason: string | null;
  /** Can't be used, for a reason the card already shows and `describedBy` names. */
  readonly refused?: boolean;
  readonly id?: string;
  readonly labelledBy?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly onClick: () => void;
}

/** The buttons side by side, and below them each reason once, so that no reason parts them. */
function CardButtons({ buttons }: Readonly<{ buttons: readonly CardButton[] }>) {
  const baseId = useId();
  const reasons = [...new Set(buttons.flatMap(({ reason }) => reason ?? []))];
  const idOf = (reason: string) => `${baseId}-${String(reasons.indexOf(reason))}`;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-2">
        {buttons.map(({ label, look, reason, refused, id, labelledBy, describedBy, onClick }) => {
          const disabled = reason !== null || refused === true;
          const described = [describedBy, reason === null ? undefined : idOf(reason)]
            .filter((value) => value !== undefined)
            .join(' ');
          return (
            <button
              key={label}
              type="button"
              id={id}
              className={BUTTON[look]}
              aria-disabled={disabled ? true : undefined}
              aria-labelledby={labelledBy}
              aria-describedby={described === '' ? undefined : described}
              onClick={disabled ? undefined : onClick}
            >
              {label}
            </button>
          );
        })}
      </div>
      {reasons.map((reason) => (
        <p
          key={reason}
          id={idOf(reason)}
          // The skeleton of the effect shows it already, and a line that goes would move the page.
          className={reason === DESCRIBING ? 'sr-only' : 'text-label text-muted'}
        >
          {reason}
        </p>
      ))}
    </div>
  );
}

/** What a person decides with. If it goes while it has the focus, `focusAfter` takes the focus. */
function DecisionPart({
  focusAfter,
  children,
}: Readonly<{ focusAfter: RefObject<HTMLElement | null>; children: ReactNode }>) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const part = ref.current;
    const next = focusAfter.current;
    // React runs this before it takes the part off the page, so the focus is still in it.
    return () => {
      if (part?.contains(document.activeElement)) next?.focus();
    };
  }, [focusAfter]);
  return (
    <div ref={ref} className="flex flex-col gap-3">
      {children}
    </div>
  );
}

type Answer = Awaited<ReturnType<RendererHost['describeAction']>>;

/**
 * What the server would do, or why it would not. While the host describes the same action once
 * more, the card keeps the text it has, so nothing moves; `load` is new each time the host asks for
 * that.
 */
function useEffectText(action: ActionRef) {
  const { describeAction } = useHost();
  const load = useCallback(() => describeAction(action), [describeAction, action]);
  const latest = useAsync(load);
  const [known, setKnown] = useState<{
    readonly action: ActionRef;
    readonly effect: AsyncState<Answer>;
  } | null>(null);
  if (latest.status !== 'loading' && known?.effect !== latest) setKnown({ action, effect: latest });
  const answered = known?.effect.status === 'success' && known.effect.value !== null;
  const kept = answered && known.action === action ? known.effect : latest;
  return { load, effect: latest.status === 'loading' ? kept : latest };
}

const textOf = (effect: AsyncState<Answer>): string | null =>
  effect.status === 'success' && typeof effect.value === 'string' ? effect.value : null;

const refusalOf = (effect: AsyncState<Answer>): string | null =>
  effect.status === 'success' && typeof effect.value === 'object'
    ? (effect.value?.unavailable ?? null)
    : null;

/**
 * What the server would do, first and largest in the card, or why it would not, which is
 * information and no fault. In a read-only host neither a refusal nor an effect nobody knows is a
 * problem to solve, so nothing is said of it.
 */
function Effect({
  id,
  effect,
  size,
  unavailable,
  readOnly,
  focusRef,
}: Readonly<{
  id: string;
  /** Lets the text take the focus of buttons that went. */
  focusRef?: RefObject<HTMLDivElement | null>;
  effect: AsyncState<Answer>;
  size: 'text-case-title' | 'text-view-heading';
  unavailable: string;
  readOnly: boolean;
}>) {
  const text = textOf(effect);
  const refusal = refusalOf(effect);
  if (readOnly && text === null && effect.status !== 'loading') return null;
  return (
    <div
      ref={focusRef}
      tabIndex={focusRef === undefined ? undefined : -1}
      className={cx('flex flex-col gap-1', FOCUS_RING)}
    >
      <p
        id={id}
        aria-busy={effect.status === 'loading'}
        className={cx(
          'break-words text-ink',
          text === null && effect.status !== 'loading' ? 'text-body' : size,
        )}
      >
        {effect.status === 'loading' ? (
          <>
            <span className="sr-only">Loading the effect summary…</span>
            <Shape>
              <Line className="w-4/5" />
            </Shape>
          </>
        ) : text !== null ? (
          unbroken(text)
        ) : refusal !== null ? (
          unbroken(refusal)
        ) : (
          <span className="font-medium text-bad">
            {effect.status === 'error' ? 'This could not be loaded.' : unavailable}
          </span>
        )}
      </p>
      {effect.status === 'loading' && (
        <Shape className="text-label">
          <Line className="w-44" />
        </Shape>
      )}
      {text !== null && <p className="text-label text-ink2">Effect, written by the server</p>}
    </div>
  );
}

const idsOf = (...ids: (string | false)[]): string | undefined =>
  ids.filter((id) => id !== false).join(' ') || undefined;

export function ApprovalCard({ props, emit }: NodeProps<ApprovalProps>) {
  const baseId = useId();
  const { action } = props;
  const { load, effect } = useEffectText(action);
  // The host asks for a fresh description (a new `load`) when a click came to nothing.
  const [clicked, setClicked] = useState<typeof load | null>(null);
  const decided = clicked === load;
  const effectText = textOf(effect);
  const refused = refusalOf(effect) !== null;
  // The host says once why nothing can be used, so no control gives a reason of its own.
  const [readOnly, cardRef] = useReadOnlyHost();
  const effectRef = useRef<HTMLDivElement>(null);
  const lockedId = `${baseId}-locked`;

  return (
    <Authored author="proposed" className="gap-1">
      <section ref={cardRef} aria-labelledby={`${baseId}-title`} className="flex flex-col gap-3">
        <Effect
          id={`${baseId}-effect`}
          effect={effect}
          size="text-case-title"
          unavailable="Effect summary unavailable. Approval stays disabled until the server can describe this action."
          readOnly={readOnly}
          focusRef={effectRef}
        />
        <h3 id={`${baseId}-title`} className="text-passage-heading text-ink">
          {unbroken(props.title)}
        </h3>
        <div className="text-body">
          <p className="text-label font-semibold text-ink">Agent&apos;s reason</p>
          <p className="break-words whitespace-pre-line text-ink2">{unbroken(props.rationale)}</p>
        </div>
        {refused && !readOnly ? null : (
          <DecisionPart focusAfter={effectRef}>
            <WarningLink />
            <CardButtons
              buttons={[
                {
                  label: 'Approve',
                  look: 'primary',
                  id: `${baseId}-approve`,
                  labelledBy:
                    effectText === null ? undefined : `${baseId}-approve ${baseId}-effect`,
                  describedBy: idsOf(
                    !(readOnly && effectText === null) && `${baseId}-effect`,
                    decided && lockedId,
                  ),
                  refused: refused || decided,
                  reason:
                    readOnly || decided
                      ? null
                      : effect.status === 'loading'
                        ? DESCRIBING
                        : effectText === null
                          ? 'The server gave no effect to approve.'
                          : null,
                  onClick: () => {
                    setClicked(() => load);
                    emit('approve', { actionId: action.actionId, args: action.args });
                  },
                },
                {
                  label: 'Reject',
                  look: 'outline',
                  describedBy: idsOf(decided && lockedId),
                  refused: decided,
                  reason: null,
                  onClick: () => {
                    setClicked(() => load);
                    emit('reject', { actionId: action.actionId });
                  },
                },
              ]}
            />
          </DecisionPart>
        )}
        <p id={lockedId} role="status" className="text-body text-ink2 empty:-mt-3">
          {decided && LOCKED}
        </p>
      </section>
    </Authored>
  );
}

const CHANNEL = { email: 'Email', chat: 'Chat', note: 'Internal note' } as const;

/** Neither waits for an approval. The host asks before a reply, and a note runs at once. */
const DRAFT_WORDS = {
  sendReply: {
    send: 'Send reply…',
    hint: 'Nothing is sent before you confirm it.',
    edited:
      'You changed the draft. Ask the agent to revise it first, so you send the text you read.',
  },
  addNote: {
    send: 'Add note',
    hint: '“Add note” runs at once, without another question.',
    edited:
      'You changed the draft. Ask the agent to revise it first, so you add the text you read.',
  },
} as const;

export function DraftEditor({ props, emit }: NodeProps<PropsOf<typeof defs.DraftEditor>>) {
  const baseId = useId();
  const { action } = props;
  const body = action.args.body;
  const { effect } = useEffectText(action);
  const effectText = textOf(effect);
  const refused = refusalOf(effect) !== null;
  const [draft, setDraft] = useState<{ readonly base: string; readonly text: string } | null>(null);
  const [sent, setSent] = useSent<string>();
  const [opened, setOpened] = useState<string | null>(null);
  const [readOnly, cardRef] = useReadOnlyHost();
  const text = draft?.base === body ? draft.text : body;
  const edited = text !== body;
  const locked = sent === body;
  const lockedId = `${baseId}-locked`;
  const reply = action.actionId === 'sendReply';
  const words = DRAFT_WORDS[action.actionId];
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
          data-unsent-note={!reply && edited ? '' : undefined}
          aria-describedby={readOnly ? undefined : `${baseId}-hint`}
          onChange={(event) => {
            setDraft({ base: body, text: event.target.value });
          }}
          className={cx(INPUT, 'w-full')}
        />
        {!readOnly && (
          <p id={`${baseId}-hint`} className="text-body text-ink2">
            {edited ? words.edited : words.hint}
          </p>
        )}
        <WarningLink />
        <CardButtons
          buttons={[
            {
              label: 'Request revision',
              look: 'outline',
              describedBy: idsOf(locked && lockedId),
              refused: locked,
              reason: readOnly
                ? null
                : !edited
                  ? 'Change the draft first to request a revision.'
                  : text.trim() === ''
                    ? 'The draft is empty.'
                    : null,
              onClick: () => {
                setSent(body);
                emit('revise', { body: text });
              },
            },
            {
              label: words.send,
              look: 'primary',
              describedBy: idsOf(
                !(readOnly && effectText === null) && `${baseId}-effect`,
                locked && lockedId,
              ),
              refused: refused || locked,
              reason: readOnly
                ? null
                : edited
                  ? 'Request a revision first.'
                  : effect.status === 'loading'
                    ? DESCRIBING
                    : effectText === null && !refused
                      ? 'The server gave no effect to send.'
                      : null,
              onClick: () => {
                setSent(body);
                emit('send', { actionId: action.actionId, args: { body } });
              },
            },
          ]}
        />
        <p id={lockedId} role="status" className="text-body text-ink2 empty:-mt-3">
          {locked && LOCKED}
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
