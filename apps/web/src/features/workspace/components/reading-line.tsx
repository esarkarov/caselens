'use client';

import type { SessionActionsResponse, Surface } from '@caselens/contracts';
import { Fragment } from 'react';

import { offerKeyOf } from '@/entities/session/rules';
import { unbroken } from '@/shared/ui/unbroken';

import { readingOrder, warningIds } from '../utils/reading-order';
import { PassageLink } from './passage-link';

interface Decision {
  readonly elementId: string;
  readonly summary: string;
}

/** What a person can still decide in this view, in reading order and in the server's words. */
function openDecisions(
  surface: Surface | null,
  actions: SessionActionsResponse | undefined,
  answered: ReadonlySet<string>,
  underway: string | null,
): Decision[] {
  if (surface === null || actions?.surfaceRev !== surface.rev) return [];
  return readingOrder(surface).flatMap((elementId) => {
    const offer = actions.offers.find((candidate) => candidate.elementId === elementId);
    if (offer?.summary == null || offer.blocked !== null) return [];
    const key = offerKeyOf(surface, offer);
    return key === underway || answered.has(key) ? [] : [{ elementId, summary: offer.summary }];
  });
}

export interface ReadingLineProps {
  readonly surface: Surface | null;
  readonly actions: SessionActionsResponse | undefined;
  /** The offers the server has already answered in this view. */
  readonly answered: ReadonlySet<string>;
  /** The offer whose decision is on its way, by `offerKeyOf`. */
  readonly underway: string | null;
  /** The passages that warn about a reply older than their decision. */
  readonly doubted: ReadonlySet<string>;
  readonly onShow: (elementId: string) => void;
}

/** Where to look first and what to decide then; absent when nothing is left to decide. */
export function ReadingLine({
  surface,
  actions,
  answered,
  underway,
  doubted,
  onShow,
}: ReadingLineProps) {
  const decisions = openDecisions(surface, actions, answered, underway);
  if (decisions.length === 0) return null;
  const warnings = new Set([...warningIds(surface), ...doubted]);
  const [firstWarning, ...others] = readingOrder(surface).filter((id) => warnings.has(id));
  const count = others.length + 1;
  return (
    <p data-testid="reading-line" className="text-body leading-7 wrap-break-word text-ink">
      {firstWarning === undefined ? (
        'Decide: '
      ) : (
        <>
          Read first:{' '}
          <PassageLink elementId={firstWarning} onShow={onShow}>
            {count === 1 ? '1 warning' : `${String(count)} warnings`}
          </PassageLink>
          . Then decide:{' '}
        </>
      )}
      {decisions.map(({ elementId, summary }, at) => (
        <Fragment key={elementId}>
          {at === 0 ? null : ', '}
          <PassageLink elementId={elementId} onShow={onShow}>
            {unbroken(summary)}
          </PassageLink>
        </Fragment>
      ))}
    </p>
  );
}
