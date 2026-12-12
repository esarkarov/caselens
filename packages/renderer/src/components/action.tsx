import type * as defs from '@caselens/catalog';
import { useCallback, useId, useState } from 'react';

import { useHost } from '../context';
import type { NodeProps, PropsOf } from '../registry';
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
    <section
      aria-labelledby={`${baseId}-title`}
      className="flex flex-col gap-3 rounded-lg border border-slate-300 bg-white p-4"
    >
      <h3 id={`${baseId}-title`} className="text-base font-semibold text-slate-900">
        {props.title}
      </h3>
      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-1">
          <dt className="font-medium text-slate-900">Effect summary (written by the server)</dt>
          <dd
            id={`${baseId}-summary`}
            aria-busy={summary.status === 'loading'}
            className="text-slate-900"
          >
            {summary.status === 'loading' && 'Loading the effect summary…'}
            {summary.status !== 'loading' &&
              (summaryText ?? (
                <span className="font-medium text-red-800">
                  Effect summary unavailable. Approval stays disabled until the server can describe
                  this action.
                </span>
              ))}
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="font-medium text-slate-900">Agent rationale</dt>
          <dd className="break-words whitespace-pre-line text-slate-700">{props.rationale}</dd>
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
          className={BUTTON.secondary}
          disabled={decided !== null}
          onClick={() => {
            setDecision({ action, kind: 'rejected' });
            emit('reject', { actionId: action.actionId });
          }}
        >
          Reject
        </button>
      </div>
      <p role="status" className="text-sm text-slate-700">
        {decided === 'approved' && 'Approval sent. The server checks it and runs the action.'}
        {decided === 'rejected' && 'Rejection sent to the agent.'}
      </p>
    </section>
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

  return (
    <section
      aria-labelledby={`${baseId}-title`}
      className="flex flex-col gap-3 rounded-lg border border-slate-300 bg-white p-4"
    >
      <h3 id={`${baseId}-title`} className="text-base font-semibold text-slate-900">
        {props.title}
      </h3>
      <p className="text-sm text-slate-700">Channel: {CHANNEL[props.channel]}</p>
      <div className="flex flex-col gap-1 text-sm">
        <p className="font-medium text-slate-900">Effect summary (written by the server)</p>
        <p
          id={`${baseId}-summary`}
          aria-busy={summary.status === 'loading'}
          className="text-slate-900"
        >
          {summary.status === 'loading' && 'Loading the effect summary…'}
          {summary.status !== 'loading' &&
            (summaryText ?? (
              <span className="font-medium text-red-800">
                Effect summary unavailable. Sending stays disabled until the server can describe
                this draft.
              </span>
            ))}
        </p>
      </div>
      <label htmlFor={`${baseId}-text`} className="text-sm font-medium text-slate-900">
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
      <p id={`${baseId}-hint`} className="text-sm text-slate-700">
        {edited
          ? 'You changed the draft. Ask the agent to revise it first, so the text sent for approval is the text you read.'
          : 'Sending asks the server for approval. Nothing is sent from the browser.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON.secondary}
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
      <p role="status" className="text-sm text-slate-700">
        {status === 'send' && 'Sent for approval.'}
        {status === 'revise' && 'Revision requested from the agent.'}
      </p>
    </section>
  );
}
