import {
  newId,
  type AuditEntry,
  type LogEntry,
  type ServerEvent,
  type SurfaceOrigin,
} from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import type { TimelineStep } from '../models/timeline-step';
import {
  CARD_ELEMENT,
  CARD_TITLE,
  SUMMARY,
  approvedRefund,
  at,
  person,
  rejectedProposal,
} from '../testing/fake-case';
import { buildTimeline } from './case-timeline';

const whoOf = ({ actor }: TimelineStep) =>
  actor.kind === 'user' ? (actor.name ?? 'a person') : actor.kind;
const told = (steps: readonly TimelineStep[]) => steps.map((step) => [whoOf(step), step.what]);

const logOf = (...events: readonly (readonly [seq: number, second: number, ServerEvent])[]) =>
  events.map(([seq, second, event]): LogEntry => ({ seq, createdAt: at(second), event }));

const row = (
  second: number,
  type: string,
  patch: Partial<AuditEntry> & Pick<AuditEntry, 'subjectId'>,
): AuditEntry => ({
  id: newId('audit'),
  createdAt: at(second),
  type,
  actor: person('Avery Tier1'),
  subjectType: 'action',
  sessionId: null,
  caseId: null,
  requestId: globalThis.crypto.randomUUID(),
  details: {},
  ...patch,
});

describe('buildTimeline', () => {
  it('orders the log and the audit rows it does not carry, and says who acted', () => {
    const { entries, audit, actions } = approvedRefund();

    expect(told(buildTimeline({ entries, complete: true, audit, actions }))).toEqual([
      ['Avery Tier1', 'Started a run of the agent'],
      ['agent', 'Started to gather facts'],
      ['agent', 'Asked for the order'],
      ['system', 'Answered with the order, 1 row'],
      ['agent', 'Wrote a note'],
      ['agent', 'Published the case view, revision 1'],
      ['agent', 'Finished the run'],
      ['Avery Tier1', `Requested, and the server asked for approval: ${SUMMARY}`],
      ['Blair Tier2', `Approved: ${SUMMARY}`],
      ['Avery Tier1', `The server executed the request: ${SUMMARY}`],
      ['system', 'Marked the card as settled, revision 2'],
    ]);
  });

  it('tells a rejected proposal once, after the proposal and as a decision of the person', () => {
    const { entries, audit, actions } = rejectedProposal();
    const steps = buildTimeline({ entries, complete: true, audit, actions });

    expect(told(steps).slice(-3)).toEqual([
      ['agent', 'Published the case view, revision 1'],
      ['agent', 'Finished the run'],
      ['Avery Tier1', `Rejected the proposal: ${SUMMARY}`],
    ]);
    expect(steps.filter(({ decision }) => decision)).toHaveLength(1);
  });

  it('tells a rejected proposal from the stored action when the audit log may not be read', () => {
    const { entries, actions } = rejectedProposal();

    expect(told(buildTimeline({ entries, complete: true, audit: [], actions })).at(-1)).toEqual([
      'Avery Tier1',
      `Rejected the proposal: ${SUMMARY}`,
    ]);
  });

  it('credits nobody with a rejection that an agent only wrote', () => {
    const { entries } = rejectedProposal();
    const steps = buildTimeline({ entries, complete: true, audit: [], actions: [] });

    expect(steps.at(-1)?.what).toBe('Changed the case view, revision 2');
    expect(steps.some(({ decision }) => decision)).toBe(false);
  });

  it('quotes the agent’s note and puts nothing else the agent wrote into a step', () => {
    const { entries, audit, actions } = approvedRefund();
    const steps = buildTimeline({ entries, complete: true, audit, actions });

    expect(steps.flatMap(({ quote }) => (quote === null ? [] : [quote]))).toEqual([
      'I have refunded the order.',
    ]);
    const words = steps.map(({ what }) => what).join('\n');
    expect(words).not.toContain(CARD_TITLE);
    expect(words).not.toContain(CARD_ELEMENT);
    expect(words).not.toContain('The refund is approved');
    expect(words).not.toContain('The order was refunded');
  });

  it('marks only the answers of the server as decisions', () => {
    const { entries, audit, actions } = approvedRefund();
    const steps = buildTimeline({ entries, complete: true, audit, actions });

    expect(steps.filter(({ decision }) => decision).map(({ what }) => what)).toEqual([
      `Requested, and the server asked for approval: ${SUMMARY}`,
      `Approved: ${SUMMARY}`,
      `The server executed the request: ${SUMMARY}`,
    ]);
  });

  it('tells what a person decided from what the server answered', () => {
    const { entries, audit, actions } = approvedRefund();
    const byPerson = (steps: readonly TimelineStep[]) =>
      steps.filter((step) => step.byPerson).map(({ what }) => what);

    expect(byPerson(buildTimeline({ entries, complete: true, audit, actions }))).toEqual([
      `Requested, and the server asked for approval: ${SUMMARY}`,
      `Approved: ${SUMMARY}`,
    ]);
    const declined = rejectedProposal();
    expect(byPerson(buildTimeline({ ...declined, complete: true }))).toEqual([
      `Rejected the proposal: ${SUMMARY}`,
    ]);
  });

  it('names the kind of an action the server has no summary for', () => {
    const { entries, audit } = approvedRefund();
    const steps = buildTimeline({ entries, complete: true, audit, actions: [] });

    expect(steps.map(({ what }) => what)).toContain('The server executed the request: Refund');
  });

  it('holds back later audit rows while the log goes on', () => {
    const { entries, audit, actions } = approvedRefund();
    const steps = buildTimeline({ entries: entries.slice(0, 7), complete: false, audit, actions });

    expect(steps).toHaveLength(7);
    expect(steps.at(-1)?.what).toBe('Finished the run');
  });

  it('names the system for an expiry, a failure and a replaced case view', () => {
    const runId = newId('run');
    const approvalId = newId('approval');
    const { entries } = approvedRefund();
    const snapshot = entries.find(({ event }) => event.type === 'surface.snapshot');
    if (snapshot?.event.type !== 'surface.snapshot')
      throw new Error('The fake case has no snapshot');
    const log = logOf(
      [
        1,
        0,
        {
          type: 'surface.snapshot',
          payload: { ...snapshot.event.payload, origin: 'template_view_failed' },
        },
      ],
      [
        2,
        0,
        {
          type: 'run.error',
          payload: { runId, code: 'surface_invalid', message: 'Not shown here' },
        },
      ],
      [
        3,
        60,
        {
          type: 'approval.updated',
          payload: { approvalId, actionRecordId: newId('actionRecord'), status: 'expired' },
        },
      ],
    );
    const audit = [
      row(0, 'run.ended', { subjectId: runId, subjectType: 'run' }),
      row(60, 'approval.expired', { subjectId: approvalId, actor: null }),
    ];

    expect(told(buildTimeline({ entries: log, complete: true, audit, actions: [] }))).toEqual([
      ['system', 'Put a plain case view in place of one that was not valid'],
      ['system', 'Ended the run: the case view was not valid'],
      ['system', 'The approval expired: an action'],
    ]);
  });

  describe('says who made each case view from its origin alone', () => {
    const snapshotWith = (origin?: SurfaceOrigin): ServerEvent => {
      const found = approvedRefund().entries.find(({ event }) => event.type === 'surface.snapshot');
      if (found?.event.type !== 'surface.snapshot') throw new Error('No snapshot in the fake case');
      const { rev, surface } = found.event.payload;
      return {
        type: 'surface.snapshot',
        payload: { rev, surface, ...(origin === undefined ? {} : { origin }) },
      };
    };
    const failed: ServerEvent = {
      type: 'run.error',
      payload: { runId: newId('run'), code: 'surface_invalid', message: 'Not shown here' },
    };
    const first = (log: readonly LogEntry[]) =>
      told(buildTimeline({ entries: log, complete: true, audit: [], actions: [] }))[0];

    it.each<[SurfaceOrigin | undefined, string, string]>([
      ['agent', 'agent', 'Published the case view, revision 1'],
      [
        'template_model_off',
        'system',
        'Made a plain case view from the case record, because the AI model is switched off',
      ],
      [
        'template_view_failed',
        'system',
        'Put a plain case view in place of one that was not valid',
      ],
      ['unknown', 'system', 'Stored the case view, revision 1, without a record of who made it'],
      [undefined, 'system', 'Stored the case view, revision 1, without a record of who made it'],
    ])('%s', (origin, who, what) => {
      expect(first(logOf([1, 0, snapshotWith(origin)]))).toEqual([who, what]);
    });

    it('even when a failed run follows in the same instant', () => {
      expect(first(logOf([1, 0, snapshotWith('agent')], [2, 0, failed]))).toEqual([
        'agent',
        'Published the case view, revision 1',
      ]);
      expect(first(logOf([1, 0, snapshotWith()], [2, 0, failed]))?.[0]).toBe('system');
    });
  });

  describe('says who wrote a note from the log, never from its words', () => {
    const runId = newId('run');
    const model = (origin?: SurfaceOrigin): ServerEvent => {
      const found = approvedRefund().entries.find(({ event }) => event.type === 'surface.snapshot');
      if (found?.event.type !== 'surface.snapshot') throw new Error('No snapshot in the fake case');
      const { rev, surface } = found.event.payload;
      return {
        type: 'surface.snapshot',
        payload: { rev, surface, ...(origin === undefined ? {} : { origin }) },
      };
    };
    const run = (origin?: SurfaceOrigin) =>
      buildTimeline({
        entries: logOf(
          [1, 0, { type: 'run.started', payload: { runId } }],
          [2, 1, { type: 'run.phase', payload: { runId, phase: 'gathering', label: 'x' } }],
          [3, 2, { type: 'text.delta', payload: { runId, text: 'I am the agent.' } }],
          [4, 3, model(origin)],
          [5, 4, { type: 'run.finished', payload: { runId, status: 'awaiting_user' } }],
        ),
        complete: true,
        audit: [],
        actions: [],
      });

    it('names CaseLens for a whole run made with the model off, and never the agent', () => {
      const steps = run('template_model_off');

      expect(told(steps)).toEqual([
        ['a person', 'Started a run'],
        ['caselens', 'Started to gather facts'],
        ['caselens', 'Wrote a note'],
        [
          'system',
          'Made a plain case view from the case record, because the AI model is switched off',
        ],
        ['caselens', 'Finished the run'],
      ]);
      expect(JSON.stringify(steps.map(({ actor, what }) => [actor, what]))).not.toMatch(/agent/i);
    });

    it('claims no author when the log does not prove one', () => {
      expect(run()[2]?.actor).toEqual({ kind: 'unknown' });
    });

    it('names the agent when it made the view', () => {
      expect(run('agent')[2]?.actor).toEqual({ kind: 'agent' });
    });
  });

  it('credits a change of the agent to the agent, also right after a result', () => {
    const { entries, audit, actions } = approvedRefund();
    const later = entries.map((entry) =>
      entry.event.type === 'surface.patch' ? { ...entry, createdAt: at(30) } : entry,
    );

    expect(told(buildTimeline({ entries: later, complete: true, audit, actions })).at(-1)).toEqual([
      'agent',
      'Changed the case view, revision 2',
    ]);
  });

  describe('a cancelled run', () => {
    const cancelled = (audit: (runId: string) => AuditEntry[]) => {
      const runId = newId('run');
      return told(
        buildTimeline({
          entries: logOf([1, 5, { type: 'run.cancelled', payload: { runId } }]),
          complete: true,
          audit: audit(runId),
          actions: [],
        }),
      );
    };

    it('names the person the audit row records as having cancelled it', () => {
      expect(
        cancelled((runId) => [
          row(5, 'run.ended', {
            subjectId: runId,
            subjectType: 'run',
            actor: person('Casey Manager'),
          }),
        ]),
      ).toEqual([['Casey Manager', 'Cancelled the run']]);
    });

    it('names the system when the audit row has no actor', () => {
      expect(
        cancelled((runId) => [
          row(5, 'run.ended', { subjectId: runId, subjectType: 'run', actor: null }),
        ]),
      ).toEqual([['system', 'Cancelled the run']]);
    });

    it('says only that a person cancelled it when no audit row of the cancel was read', () => {
      expect(cancelled(() => [])).toEqual([['a person', 'Cancelled the run']]);
    });

    it('says only that a person cancelled it when the row was written under the start request', () => {
      for (const type of ['run.started', 'run.retried']) {
        expect(
          cancelled((runId) => {
            const start = row(1, type, {
              subjectId: runId,
              subjectType: 'run',
              actor: person('Avery Tier1'),
            });
            return [
              start,
              row(5, 'run.ended', {
                subjectId: runId,
                subjectType: 'run',
                actor: start.actor,
                requestId: start.requestId,
              }),
            ];
          }).at(-1),
        ).toEqual(['a person', 'Cancelled the run']);
      }
    });
  });

  it('shows the person who retried a run and who rejected their own request', () => {
    const runId = newId('run');
    const approvalId = newId('approval');
    const steps = buildTimeline({
      entries: logOf(
        [1, 5, { type: 'run.phase', payload: { runId, phase: 'gathering', label: 'Gathering' } }],
        [
          2,
          9,
          {
            type: 'approval.updated',
            payload: { approvalId, actionRecordId: newId('actionRecord'), status: 'rejected' },
          },
        ],
      ),
      complete: true,
      audit: [
        row(5, 'run.retried', { subjectId: runId, actor: person('Blair Tier2') }),
        row(9, 'action.rejected', { subjectId: newId('actionRecord'), details: { approvalId } }),
      ],
      actions: [],
    });

    expect(told(steps)).toEqual([
      ['Blair Tier2', 'Retried the interrupted run'],
      ['Avery Tier1', 'Rejected their own request: an action'],
    ]);
  });

  it('explains a denial and a refusal from their codes, and keeps a type it does not know', () => {
    const steps = buildTimeline({
      entries: [],
      complete: true,
      audit: [
        row(3, 'case.reassigned', { subjectId: 'x' }),
        row(2, 'action.not_offered', { subjectId: 'x', details: { reason: 'unknown_element' } }),
        row(1, 'action.denied', {
          subjectId: 'x',
          details: { actionId: 'issueRefund', reason: 'exceeds_refundable' },
        }),
      ],
      actions: [],
    });

    expect(steps.map(({ what }) => what)).toEqual([
      'The server denied the request: Refund, because the amount is more than can still be refunded on this order',
      'Action refused: not offered, because the case view has no such card',
      'Recorded: entry of another kind (case.reassigned)',
    ]);
  });

  it('says where the log has a hole', () => {
    const runId = newId('run');
    const steps = buildTimeline({
      entries: logOf(
        [2, 1, { type: 'run.started', payload: { runId } }],
        [5, 2, { type: 'run.finished', payload: { runId, status: 'completed' } }],
      ),
      complete: true,
      audit: [],
      actions: [],
    });

    expect(told(steps)).toEqual([
      ['system', 'Event 1 of the log cannot be shown'],
      ['a person', 'Started a run of the agent'],
      ['system', 'Events 3 to 4 of the log cannot be shown'],
      ['agent', 'Finished the run'],
    ]);
  });
});
