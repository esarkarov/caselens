import type { ActionRecord, ActionRef, Run, SessionActionsResponse } from '@caselens/contracts';

import { sameOffer } from './command-outcome';

const START = 'Proposal rejected by ';
const BEFORE_REASON = '. Reason: ';
/** How many rejections the server gives a run (`apps/api/src/features/actions/approvals.ts`). */
const TOLD_REJECTIONS = 5;

/** A person rejected the proposal itself: nobody had requested it, so there is no approval. */
export const isRejectedProposal = (record: ActionRecord): boolean =>
  record.status === 'rejected' && record.approval === null;

/**
 * Whether a text has the form the server gives a rejected card (`declinedText` in
 * `apps/api/src/features/actions/decline.ts`). An agent can write the same form, so it proves
 * nothing: only a stored record does.
 */
export const saysProposalRejected = (text: string): boolean =>
  text.startsWith(START) && text.includes(BEFORE_REASON);

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

/** The end of the server's text, from the time on; only the name before it can change later. */
const endOf = ({ createdAt, summary, decisionReason }: ActionRecord): string =>
  ` on ${DATE.format(new Date(createdAt))}, ${createdAt.slice(11, 16)} UTC: ${summary ?? ''}${BEFORE_REASON}${decisionReason ?? ''}`;

/** The stored rejection that a text of the view stands for, or null when no record proves it. */
export function rejectionShown(
  elementId: string,
  text: string,
  records: readonly ActionRecord[],
): ActionRecord | null {
  if (!saysProposalRejected(text)) return null;
  const found = records.find(
    (record) =>
      isRejectedProposal(record) && record.elementId === elementId && text.endsWith(endOf(record)),
  );
  return found ?? null;
}

/**
 * The stored rejection that took the place of an element's proposal. While the element still
 * offers it, an older rejection of the same proposal is no answer to this one.
 */
export function rejectionOf(
  elementId: string,
  offer: ActionRef,
  { offers, actions }: SessionActionsResponse,
): ActionRecord | null {
  const same = (item: ActionRef & { readonly elementId: string }) =>
    item.elementId === elementId && sameOffer(item, offer);
  if (offers.some(same)) return null;
  return actions.find((record) => isRejectedProposal(record) && same(record)) ?? null;
}

const decidedAt = ({ approval, createdAt }: ActionRecord): number =>
  Date.parse(approval?.decidedAt ?? createdAt);

/**
 * Whether the next run is the first to be told of this rejection: none started after it, and it is
 * among the newest ones that a run is given. `latestRun` is undefined while it is not known.
 */
export function awaitsNextRun(
  rejection: ActionRecord,
  records: readonly ActionRecord[],
  latestRun: Pick<Run, 'startedAt'> | null | undefined,
): boolean {
  if (latestRun === undefined) return false;
  const at = decidedAt(rejection);
  if (latestRun !== null && Date.parse(latestRun.startedAt) > at) return false;
  const newer = records.filter((record) => record.status === 'rejected' && decidedAt(record) > at);
  return newer.length < TOLD_REJECTIONS;
}
