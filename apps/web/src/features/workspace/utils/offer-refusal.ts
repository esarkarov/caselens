import type {
  ActionOffer,
  ActionRecord,
  ActionStatus,
  SessionActionsResponse,
} from '@caselens/contracts';

import { sameOffer } from '@/entities/session/rules';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import type { OfferBlock } from '../models/command-outcome';
import { BLOCK_WORDS } from './explain-command';

/** The server did not accept the action, and nothing more is known. */
export const NOT_ACCEPTED = 'Not available. The server did not accept this action.';

const HOLDS_THE_OFFER: ReadonlySet<ActionStatus> = new Set([
  'executing',
  'pending_approval',
  'executed',
]);

const isKnown = (reason: string): reason is OfferBlock => Object.hasOwn(BLOCK_WORDS, reason);

function requestedWords(summary: string | null, request: ActionRecord | undefined): string {
  const named = (words: string) => (summary === null ? words : `${words}: ${summary}`);
  switch (request?.status) {
    case 'executed': {
      const at = request.executedAt;
      const done = at === null ? 'Already done' : `Already done on ${formatUtcDateTime(at)}`;
      return `${named(done)}. It cannot be requested again.`;
    }
    case 'pending_approval':
      return `${named('Already requested')}. It is waiting for approval.`;
    case 'executing':
      return `${named('Already approved')}. It is being carried out.`;
    case 'denied':
    case 'rejected':
    case 'expired':
    case 'failed':
    case undefined:
      return `${named('Already requested')}.`;
  }
}

/**
 * Why the server would not take an offer now, or null when it would. The card and "Server check"
 * both show these words. `answered`: the server answered this offer since it was read.
 */
export function refusalOf(
  offer: Pick<ActionOffer, 'actionId' | 'args' | 'summary'> & { readonly blocked: string | null },
  requests: readonly ActionRecord[],
  answered = false,
): string | null {
  const reason = offer.blocked ?? (answered ? 'answered' : null);
  if (reason === null) return null;
  if (!isKnown(reason)) return NOT_ACCEPTED;
  if (reason !== 'already_requested') return `Not available: ${BLOCK_WORDS[reason]}.`;
  const request = requests.find(
    (candidate) => HOLDS_THE_OFFER.has(candidate.status) && sameOffer(candidate, offer),
  );
  return requestedWords(request?.summary ?? offer.summary, request);
}

/** Every refusal of the last read as one text, so that a read that changes none renders nothing. */
export const allRefusals = ({ offers, actions }: SessionActionsResponse): string =>
  offers.flatMap((offer) => refusalOf(offer, actions) ?? []).join('\n');
