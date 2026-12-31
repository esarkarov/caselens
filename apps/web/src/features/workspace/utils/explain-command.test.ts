import { describe, expect, it } from 'vitest';

import type { Outcome } from '../models/command-outcome';
import { describeOutcome, isTerminal, settlesOffer, startsRun, toneOf } from './explain-command';

type Kind = Outcome['kind'];

const SUMMARY = 'Refund 6.00 USD on order HG-1002';

/** One of each kind; a new kind does not compile until it is listed here. */
const EVERY: { readonly [K in Kind]: Extract<Outcome, { kind: K }> } = {
  executed: { kind: 'executed' },
  failed: { kind: 'failed' },
  pending_approval: { kind: 'pending_approval' },
  executing: { kind: 'executing' },
  not_executed: { kind: 'not_executed', status: 'expired' },
  denied: { kind: 'denied', reason: null },
  blocked: { kind: 'blocked', reason: 'answered' },
  stale: { kind: 'stale' },
  taken: { kind: 'taken' },
  closed: { kind: 'closed' },
  key_reused: { kind: 'key_reused' },
  gone: { kind: 'gone' },
  changed: { kind: 'changed' },
  forbidden: { kind: 'forbidden' },
  not_verified: { kind: 'not_verified' },
  signed_out: { kind: 'signed_out' },
  unreached: { kind: 'unreached' },
  unavailable_not_sent: { kind: 'unavailable_not_sent' },
  prices_not_set: { kind: 'prices_not_set' },
  result_not_known: { kind: 'result_not_known' },
  server_error: { kind: 'server_error' },
  unexpected: { kind: 'unexpected' },
  rate_limited: { kind: 'rate_limited', wait: 'in a moment' },
  run_cap: { kind: 'run_cap', reached: { cap: 'daily_runs', opensAt: null } },
  busy: { kind: 'busy' },
  agent_started: { kind: 'agent_started' },
  agent_busy: { kind: 'agent_busy' },
  agent_refused: { kind: 'agent_refused' },
  agent_invalid: { kind: 'agent_invalid' },
  reject_recorded: { kind: 'reject_recorded' },
  reject_busy: { kind: 'reject_busy' },
  reject_forbidden: { kind: 'reject_forbidden' },
  reject_settled: { kind: 'reject_settled', why: 'Already requested.', waiting: false },
  reject_cancelled: { kind: 'reject_cancelled' },
  proposal_rejected: { kind: 'proposal_rejected' },
  reject_not_stored: { kind: 'reject_not_stored' },
};
const ALL: readonly Outcome[] = Object.values(EVERY);
const kindsWhere = (holds: (outcome: Outcome) => boolean) =>
  ALL.filter(holds)
    .map(({ kind }) => kind)
    .sort();

describe('the request and its key', () => {
  it('are kept for a retry exactly while the action may have run unseen, or nothing was done yet', () => {
    expect(kindsWhere((outcome) => !isTerminal(outcome))).toEqual([
      'prices_not_set',
      'rate_limited',
      'result_not_known',
      'server_error',
      'unavailable_not_sent',
      'unexpected',
      'unreached',
    ]);
  });
});

describe('a proposal on screen', () => {
  it('is not sent again after the server answered it for good, and stays open otherwise', () => {
    expect(kindsWhere(settlesOffer)).toEqual([
      'changed',
      'closed',
      'denied',
      'forbidden',
      'gone',
      'not_executed',
      'taken',
    ]);
  });
});

describe('a run on its way', () => {
  it('follows only an answer with which the server accepted one', () => {
    expect(kindsWhere(startsRun)).toEqual(['agent_started', 'reject_recorded']);
  });
});

describe('success', () => {
  it('is shown and said only for an action the server ran', () => {
    expect(kindsWhere((outcome) => toneOf(outcome) === 'success')).toEqual(['executed']);
    for (const summary of [SUMMARY, null]) {
      expect(kindsWhere((outcome) => /^Done\b/.test(describeOutcome(outcome, summary)))).toEqual([
        'executed',
      ]);
    }
  });

  it('is not suggested by the tone of an answer that did nothing or is not known', () => {
    expect(kindsWhere((outcome) => toneOf(outcome) === 'progress')).toEqual([
      'agent_started',
      'executing',
      'pending_approval',
      'proposal_rejected',
      'reject_cancelled',
      'reject_recorded',
    ]);
  });

  it('leaves an answer nobody knows a warning, never an error', () => {
    expect(kindsWhere((outcome) => toneOf(outcome) === 'warning')).toEqual([
      'result_not_known',
      'server_error',
      'unexpected',
      'unreached',
    ]);
  });
});
