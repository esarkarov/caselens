'use client';

import type { ActionRecord, Case, SequencedEvent, Surface } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';

import { meQuery } from '@/entities/person';
import type { Author } from '@/entities/session/rules';
import { CASE_STATUS_WORDS, CASE_TYPE_WORDS } from '@/shared/constants/case-words';
import { unbroken } from '@/shared/ui/unbroken';

import { useSessionActions } from '../hooks/use-session-actions';
import { orderCurrency } from '../utils/order-currency';
import { lookupsOf } from '../utils/run-activity';
import { ActionsPanel } from './actions-panel';
import { PartHeading } from './part-heading';
import { RefundLimits } from './refund-limits';

const Fact = ({ label, children }: Readonly<{ label: string; children: ReactNode }>) => (
  <div className="flex flex-wrap justify-between gap-x-3">
    <dt className="text-ink2">{label}</dt>
    <dd className="font-semibold break-all">{children}</dd>
  </div>
);

function CaseFacts({ caseRecord }: Readonly<{ caseRecord: Case }>) {
  const userId = useQuery(meQuery()).data?.principal.userId;
  const { assigneeUserId, customerRef, orderRef } = caseRecord;
  return (
    <dl className="flex flex-col gap-1">
      <Fact label="Type">{CASE_TYPE_WORDS[caseRecord.type]}</Fact>
      <Fact label="Status">{CASE_STATUS_WORDS[caseRecord.status]}</Fact>
      <Fact label="Customer">
        <span className="font-mono font-medium">{unbroken(customerRef)}</span>
      </Fact>
      <Fact label="Order">
        {orderRef === null ? (
          'None'
        ) : (
          <span className="font-mono font-medium">{unbroken(orderRef)}</span>
        )}
      </Fact>
      <Fact label="Assignee">
        {assigneeUserId === null ? 'Unassigned' : assigneeUserId === userId ? 'You' : 'Assigned'}
      </Fact>
    </dl>
  );
}

export interface ReadInRunProps {
  readonly runEvents: readonly SequencedEvent[];
  readonly run: 'none' | 'active' | 'ended';
  readonly author: Author;
}

function ReadInRun({ runEvents, run, author }: ReadInRunProps) {
  if (author === 'caselens') {
    return <p className="text-ink2">Nothing. The model was not called.</p>;
  }
  const lookups = lookupsOf(runEvents, run === 'active');
  if (lookups.length === 0) {
    return (
      <p className="text-ink2">
        {run === 'none'
          ? 'No run yet.'
          : run === 'active'
            ? 'Nothing yet.'
            : 'Nothing is recorded.'}
      </p>
    );
  }
  return (
    <ul aria-label="What the agent read" className="flex flex-col gap-1.5">
      {lookups.map((lookup) => (
        <li key={lookup.seq} className="flex flex-wrap justify-between gap-x-3">
          <span>{lookup.name}</span>
          <span className="font-semibold">{lookup.result}</span>
          {lookup.notes.length === 0 ? null : (
            <span className="w-full text-detail text-ink2">
              {lookup.notes.map(({ text, mustLook }, index) => (
                <Fragment key={text}>
                  {index === 0 ? null : '. '}
                  {mustLook ? (
                    <span className="bg-mark box-decoration-clone px-1 py-0.5 font-semibold text-markink">
                      {text}
                    </span>
                  ) : (
                    text
                  )}
                </Fragment>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export interface RecordPaneProps extends ReadInRunProps {
  readonly sessionId: string;
  readonly caseRecord: Case;
  /** Only for the order of the proposals; none of its words are shown here. */
  readonly surface: Surface | null;
  readonly answered: ReadonlySet<string>;
  /** The id of the waiting request whose rejection is on its way. */
  readonly rejectedRequest: string | null;
  readonly onReject: (record: ActionRecord) => void;
}

/** What the server says. No word here is taken from the case view the agent composed. */
export function RecordPane({
  sessionId,
  caseRecord,
  surface,
  answered,
  rejectedRequest,
  onReject,
  ...read
}: RecordPaneProps) {
  const actions = useSessionActions(sessionId);
  return (
    <>
      <p className="text-label text-ink2">From the server, not the agent.</p>
      <ActionsPanel
        sessionId={sessionId}
        surface={surface}
        answered={answered}
        rejectedRequest={rejectedRequest}
        onReject={onReject}
      />
      <PartHeading>Case</PartHeading>
      <CaseFacts caseRecord={caseRecord} />
      <PartHeading>What the agent read</PartHeading>
      <ReadInRun {...read} />
      <RefundLimits currency={orderCurrency(actions.data)} />
    </>
  );
}
