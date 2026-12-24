import type * as defs from '@caselens/catalog';
import { useCallback, useId, useState } from 'react';

import { useHost } from '../context';
import type { NodeProps, PropsOf } from '../registry';
import { Authored } from './authorship';
import { BUTTON, INPUT, cx } from './styles';
import { useAsync } from './use-async';

type ApprovalProps = PropsOf<typeof defs.ApprovalCard>;

export function ApprovalCard({ props, emit }: NodeProps<ApprovalProps>) {
  const { describeAction } = useHost();
  const baseId = useId();
  const { action } = props;
  const load = useCallback(() => describeAction(action), [describeAction, action]);
  const summary = useAsync(load);
  const [decision, setDecision] = useState<{
    readonly action: ApprovalProps['action'];
    readonly kind: 'approved' | 'rejected';
  } | null>(null);
  const decided = decision?.action === action ? decision.kind : null;
  const summaryText = summary.status === 'success' ? summary.value : null;
  const canApprove = summaryText !== null && decided === null;

  return (
    <Authored author="proposed" className="gap-1">
      <section aria-labelledby={`${baseId}-title`} className="flex flex-col gap-3 bg-pane p-4">
        <h3 id={`${baseId}-title`} className="text-passage-heading text-ink">
          {props.title}
        </h3>
        <dl className="flex flex-col gap-3 text-body">
          <div className="flex flex-col gap-1">
            <dt className="text-label font-semibold text-ink">
              Effect summary (written by the server)
            </dt>
            <dd
              id={`${baseId}-summary`}
              aria-busy={summary.status === 'loading'}
              className="text-ink"
            >
              {summary.status === 'loading' && 'Loading the effect summary…'}
              {summary.status !== 'loading' &&
                (summaryText ?? (
                  <span className="font-medium text-bad">
                    Effect summary unavailable. Approval stays disabled until the server can
                    describe this action.
                  </span>
                ))}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-label font-semibold text-ink">Agent rationale</dt>
            <dd className="break-words whitespace-pre-line text-ink2">{props.rationale}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON.primary}
            disabled={!canApprove}
            aria-describedby={`${baseId}-summary`}
            onClick={() => {
              setDecision({ action, kind: 'approved' });
              emit('approve', { actionId: action.actionId, args: action.args });
            }}
          >
            Approve
          </button>
          <button
            type="button"
            className={BUTTON.outline}
            disabled={decided !== null}
            onClick={() => {
              setDecision({ action, kind: 'rejected' });
              emit('reject', { actionId: action.actionId });
            }}
          >
            Reject
          </button>
        </div>
        <p role="status" className="text-body text-ink2">
          {decided === 'approved' && 'Approval sent. The server checks it and runs the action.'}
          {decided === 'rejected' && 'Rejection sent to the agent.'}
        </p>
      </section>
    </Authored>
  );
}

const CHANNEL = { email: 'Email', chat: 'Chat', note: 'Internal note' } as const;

export function DraftEditor({ props, emit }: NodeProps<PropsOf<typeof defs.DraftEditor>>) {
  const { describeAction } = useHost();
  const baseId = useId();
  const { action } = props;
  const body = action.args.body;
  const load = useCallback(() => describeAction(action), [describeAction, action]);
  const summary = useAsync(load);
  const summaryText = summary.status === 'success' ? summary.value : null;
  const [draft, setDraft] = useState<{ readonly base: string; readonly text: string } | null>(null);
  const [sent, setSent] = useState<{
    readonly base: string;
    readonly kind: 'send' | 'revise';
  } | null>(null);
  const text = draft?.base === body ? draft.text : body;
  const edited = text !== body;
  const status = sent?.base === body ? sent.kind : null;
  const reply = action.actionId === 'sendReply';

  const card = (
    <section
      aria-labelledby={`${baseId}-title`}
      className={cx('flex flex-col gap-3 p-4', reply ? 'bg-pane' : 'border border-line bg-sheet')}
    >
      <h3 id={`${baseId}-title`} className="text-passage-heading text-ink">
        {props.title}
      </h3>
      <p className="text-body text-ink2">Channel: {CHANNEL[props.channel]}</p>
      <div className="flex flex-col gap-1 text-body">
        <p className="text-label font-semibold text-ink">Effect summary (written by the server)</p>
        <p id={`${baseId}-summary`} aria-busy={summary.status === 'loading'} className="text-ink">
          {summary.status === 'loading' && 'Loading the effect summary…'}
          {summary.status !== 'loading' &&
            (summaryText ?? (
              <span className="font-medium text-bad">
                Effect summary unavailable. Sending stays disabled until the server can describe
                this draft.
              </span>
            ))}
        </p>
      </div>
      <label htmlFor={`${baseId}-text`} className="text-label font-semibold text-ink">
        Draft text
      </label>
      <textarea
        id={`${baseId}-text`}
        rows={8}
        maxLength={4000}
        value={text}
        aria-describedby={`${baseId}-hint`}
        onChange={(event) => {
          setDraft({ base: body, text: event.target.value });
        }}
        className={cx(INPUT, 'w-full')}
      />
      <p id={`${baseId}-hint`} className="text-body text-ink2">
        {edited
          ? 'You changed the draft. Ask the agent to revise it first, so the text sent for approval is the text you read.'
          : 'Sending asks the server for approval. Nothing is sent from the browser.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON.outline}
          disabled={!edited || text.trim() === ''}
          onClick={() => {
            setSent({ base: body, kind: 'revise' });
            emit('revise', { body: text });
          }}
        >
          Request revision
        </button>
        <button
          type="button"
          className={BUTTON.primary}
          disabled={edited || status === 'send' || summaryText === null}
          aria-describedby={`${baseId}-summary`}
          onClick={() => {
            setSent({ base: body, kind: 'send' });
            emit('send', { actionId: action.actionId, args: { body } });
          }}
        >
          Send for approval
        </button>
      </div>
      <p role="status" className="text-body text-ink2">
        {status === 'send' && 'Sent for approval.'}
        {status === 'revise' && 'Revision requested from the agent.'}
      </p>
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
