import {
  newId,
  type ActionOffer,
  type ActionRecord,
  type ActionRef,
  type LogEntry,
  type ServerEvent,
  type SessionActionsResponse,
  type Surface,
} from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { sessionId } from '../testing/fake-event-source';
import { replyDoubt, writtenBefore, type NotHappening } from './reply-doubt';

type Element = Surface['elements'][string];

const refund = (amountMinor: number) =>
  ({
    actionId: 'issueRefund',
    args: { orderId: 'HG-1002', amountMinor, currency: 'USD' },
  }) as const satisfies ActionRef;
const REFUND = refund(600);
const REPLY = {
  actionId: 'sendReply',
  args: { body: 'We are refunding 6.00 USD.' },
} as const satisfies ActionRef;
const DECIDED_AT = '2026-12-11T09:05:00.000Z';
const DECLINED =
  'Proposal rejected by Tess Tier on 11 December 2026, 09:05 UTC: Refund 6.00 USD. Reason: No.';

const card = (id: string, action: ActionRef): Element => ({
  id,
  type: 'ApprovalCard',
  v: 1,
  props: { title: 'Refund', rationale: 'It was late.', action },
});
const text = (id: string, words: string): Element => ({
  id,
  type: 'Text',
  v: 1,
  props: { text: words },
});
const draft = (id: string): Element => ({
  id,
  type: 'DraftEditor',
  v: 1,
  props: { title: 'Reply', action: REPLY },
});

const view = (...elements: Element[]): Surface => ({
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 3,
  root: 'root',
  elements: {
    root: { id: 'root', type: 'Stack', v: 1, props: {}, children: elements.map(({ id }) => id) },
    ...Object.fromEntries(elements.map((element) => [element.id, element])),
  },
  state: {},
});

const offer = (elementId: string, action: ActionRef): ActionOffer => ({
  elementId,
  ...action,
  summary: null,
  requiredRole: null,
  blocked: null,
});

const requested = (
  status: ActionRecord['status'],
  approval: 'approved' | 'rejected' | 'expired',
  action: ActionRef = REFUND,
): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...action,
  status,
  summary: 'Refund 6.00 USD',
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: DECIDED_AT,
  executedAt: null,
  denialReason: null,
  decisionReason: null,
  approval: {
    id: newId('approval'),
    requiredRole: 'tier2',
    status: approval,
    expiresAt: '2026-12-12T09:05:00.000Z',
    decidedBy: null,
    decidedAt: null,
    reason: null,
  },
});

const known = (
  offers: readonly ActionOffer[],
  ...actions: ActionRecord[]
): SessionActionsResponse => ({ surfaceRev: 3, offers: [...offers], actions });

const NONE: ReadonlySet<string> = new Set();
const NO_DOUBT = { replies: [], notHappening: [] };

describe('replyDoubt', () => {
  const surface = view(card('refund', REFUND), draft('reply'));
  const offers = [offer('refund', REFUND), offer('reply', REPLY)];

  it('names the reply and the rejected action beside it', () => {
    const rejected = requested('rejected', 'rejected');

    expect(replyDoubt(surface, known(offers, rejected), NONE)).toEqual({
      replies: ['reply'],
      notHappening: [{ elementId: 'refund', record: rejected, shown: false }],
    });
  });

  it('says nothing from a read of another revision than the view on screen', () => {
    const read = { ...known(offers, requested('rejected', 'rejected')), surfaceRev: 2 };

    expect(replyDoubt(surface, read, NONE)).toEqual(NO_DOUBT);
  });

  it.each(['executed', 'executing', 'failed'] as const)(
    'does not call an approved action that is %s one that will not happen',
    (status) => {
      const read = known(offers, requested(status, 'approved'));

      expect(replyDoubt(surface, read, NONE).notHappening).toEqual([]);
    },
  );

  it('does not take the rejection of another amount for one of this card', () => {
    const read = known(offers, requested('rejected', 'rejected', refund(400)));

    expect(replyDoubt(surface, read, NONE).notHappening).toEqual([]);
  });

  it('does not believe a text that says so without a stored rejection', () => {
    const claimed = view(text('refund', DECLINED), draft('reply'));

    expect(replyDoubt(claimed, known([offer('reply', REPLY)]), NONE).notHappening).toEqual([]);
  });
});

describe('writtenBefore', () => {
  const rejected = requested('rejected', 'rejected');
  const byApprover: NotHappening = { elementId: 'refund', record: rejected, shown: false };
  const onTheView: NotHappening = { elementId: 'refund', record: rejected, shown: true };

  const published: ServerEvent = {
    type: 'surface.snapshot',
    payload: { rev: 1, surface: view(card('refund', REFUND), draft('reply'), draft('second')) },
  };
  const wrote = (element: Element): ServerEvent => ({
    type: 'surface.patch',
    payload: {
      rev: 2,
      patch: { surfaceId: 'case-view', baseRev: 1, ops: [{ op: 'upsert', element }] },
    },
  });
  const settled = (
    status: 'pending' | 'approved' | 'rejected' | 'expired',
    actionRecordId = rejected.id,
  ): ServerEvent => ({
    type: 'approval.updated',
    payload: { approvalId: newId('approval'), actionRecordId, status },
  });
  const log = (...events: ServerEvent[]): LogEntry[] =>
    events.map((event, index) => ({ seq: index + 1, event, createdAt: DECIDED_AT }));

  it.each<[string, NotHappening, ServerEvent]>([
    ['an approver’s rejection', byApprover, settled('rejected')],
    ['an expiry', byApprover, settled('expired')],
    ['a rejection on the view', onTheView, wrote(text('refund', DECLINED))],
  ])('compares a reply with %s', (_what, decision, event) => {
    expect(writtenBefore(['reply'], decision, log(published, event))).toBe(true);
    expect(writtenBefore(['reply'], decision, log(published, event, wrote(draft('reply'))))).toBe(
      false,
    );
  });

  it('is true when only one of several replies is older', () => {
    const entries = log(published, settled('rejected'), wrote(draft('reply')));

    expect(writtenBefore(['reply', 'second'], byApprover, entries)).toBe(true);
    expect(writtenBefore(['second', 'reply'], byApprover, entries)).toBe(true);
  });

  it.each<[string, ServerEvent[]]>([
    ['no decision', [published]],
    [
      'only the decision of another request',
      [published, settled('rejected', newId('actionRecord'))],
    ],
    ['only an approval', [published, settled('approved')]],
    ['no writing of the reply', [wrote(card('refund', REFUND)), settled('rejected')]],
  ])('does not know when the log has %s', (_what, events) => {
    expect(writtenBefore(['reply'], byApprover, log(...events))).toBeNull();
  });
});
