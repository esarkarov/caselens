'use client';

import type {
  ActionRecord,
  ActionRef,
  ActionRequest,
  Interaction,
  SessionActionsResponse,
  Surface,
} from '@caselens/contracts';
import type { SurfaceStore } from '@caselens/renderer';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';

import { actionKeys, sessionActionsQuery } from '@/entities/session';
import {
  canonicalJson,
  offerAt,
  offerKeyOf,
  rejectionOf,
  sameOffer,
} from '@/entities/session/rules';

import { declineProposal, requestAction } from './infrastructure/action-queries';
import { errorOutcome } from './infrastructure/command-error';
import {
  actionConflict,
  interactionConflict,
  isTerminal,
  recordOutcome,
  rejectOutcome,
  settlesOffer,
  type OfferBlock,
  type Outcome,
} from './domain/command-outcome';
import { declineProblem } from './infrastructure/decline-error';
import { cardChanged, isStored, type DeclineProblem } from './domain/decline-problem';
import { NOT_ACCEPTED, refusalOf } from './domain/offer-refusal';
import { sendInteraction, snapshotQuery } from './infrastructure/queries';
import { rejectionEnd, type PendingRejection } from './domain/rejection-end';

type Pending = {
  /** The server's text for the action this is about, to name it in the result. */
  readonly summary: string | null;
} & (
  | { readonly route: 'action'; readonly body: ActionRequest; readonly offerKey: string }
  | {
      readonly route: 'agent';
      readonly interaction: Interaction;
      readonly offerKey: string | null;
    }
);

/** An approve waiting for the person's confirmation; nothing was sent for it. */
export interface PendingApproval {
  readonly elementId: string;
  /** What the person saw when they chose Approve; another view or offer by now is not it. */
  readonly surfaceRev: number;
  readonly offer: ActionRef;
  readonly summary: string;
  /** The agent's own words, from the card. */
  readonly reason: string | null;
}

export interface CommandNotice {
  /** Grows with every notice, so the same outcome twice is still announced. */
  readonly id: number;
  readonly outcome: Outcome;
  readonly summary: string | null;
}

/** The rejection of a proposal whose dialog stays open until the server has stored it. */
interface Decline {
  readonly sending: boolean;
  /** What was sent last, so that the same reason goes out again as the same request. */
  readonly sent: { readonly interaction: Interaction; readonly reason: string } | null;
  readonly problem: DeclineProblem | null;
}

const NOT_DECLINED: Decline = { sending: false, sent: null, problem: null };

const NONE_ANSWERED: ReadonlySet<string> = new Set();

/** Every refusal of the last read as one text, so that a read that changes none renders nothing. */
const allRefusals = ({ offers, actions }: SessionActionsResponse): string =>
  offers.flatMap((offer) => refusalOf(offer, actions) ?? []).join('\n');

/** After these answers a run that the server accepted is on its way. */
const startsRun = (outcome: Outcome): boolean =>
  outcome.kind === 'agent_started' || outcome.kind === 'reject_recorded';

/** The reason a person typed for a reject, or null for any other request. */
const reasonOf = (request: Pending): string | null => {
  if (request.route !== 'agent' || request.interaction.event !== 'reject') return null;
  const { payload } = request.interaction;
  return payload !== null &&
    typeof payload === 'object' &&
    'reason' in payload &&
    typeof payload.reason === 'string'
    ? payload.reason
    : null;
};

const rationaleOf = (surface: Surface, elementId: string): string | null => {
  const rationale = surface.elements[elementId]?.props['rationale'];
  return typeof rationale === 'string' ? rationale : null;
};

const sameRequest = (a: Omit<ActionRequest, 'idempotencyKey'>, b: ActionRequest): boolean =>
  a.surfaceId === b.surfaceId &&
  a.elementId === b.elementId &&
  a.surfaceRev === b.surfaceRev &&
  canonicalJson(a.args) === canonicalJson(b.args);

const sameInteraction = (a: Interaction, b: Interaction): boolean =>
  a.surfaceId === b.surfaceId &&
  a.rev === b.rev &&
  a.elementId === b.elementId &&
  a.event === b.event &&
  canonicalJson(a.payload) === canonicalJson(b.payload);

/**
 * Sends what the case view dispatches and says honestly what the server answered.
 * `commanded` refreshes the snapshot and follows any run the command started; it is told whether
 * the server accepted one.
 */
export function useWorkspaceCommands(
  sessionId: string,
  store: SurfaceStore,
  commanded: (runStarted?: boolean) => void,
) {
  const client = useQueryClient();
  const [notice, setNotice] = useState<CommandNotice | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [sending, setSending] = useState(false);
  const [rejection, setRejection] = useState<PendingRejection | null>(null);
  const [decline, setDecline] = useState(NOT_DECLINED);
  const [unsentReason, setUnsentReason] = useState<string | null>(null);
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  const [described, setDescribed] = useState({ attempt: 0, failed: false });
  const pending = useRef<Pending | null>(null);
  const answered = useRef(NONE_ANSWERED);
  /** The same set for rendering; the ref answers a click that comes before the next render. */
  const [answeredOffers, setAnsweredOffers] = useState(NONE_ANSWERED);
  const busy = useRef(false);

  const announce = useCallback((outcome: Outcome, summary: string | null = null) => {
    setNotice((previous) => ({ id: (previous?.id ?? 0) + 1, outcome, summary }));
    // Cards keep what they showed after a click until they are asked to look again.
    setDescribed((now) => ({ ...now, attempt: now.attempt + 1 }));
  }, []);

  const freshActions = useCallback(
    () => client.query({ ...sessionActionsQuery(sessionId), staleTime: 0 }),
    [client, sessionId],
  );

  const outcomeOf = useCallback(
    async (request: Pending): Promise<Outcome> => {
      try {
        if (request.route === 'action') {
          const { action } = await requestAction(sessionId, request.body);
          return recordOutcome(action);
        }
        await sendInteraction(sessionId, request.interaction);
        return { kind: 'agent_started' };
      } catch (error) {
        const mapped = errorOutcome(error, request.route);
        if (mapped !== 'conflict') return mapped;
        try {
          return request.route === 'action'
            ? actionConflict(request.body, await freshActions())
            : interactionConflict(
                request.interaction,
                await client.query({ ...snapshotQuery(sessionId), staleTime: 0 }),
              );
        } catch {
          return request.route === 'action' ? { kind: 'key_reused' } : { kind: 'agent_refused' };
        }
      }
    },
    [client, freshActions, sessionId],
  );

  const answerOf = useCallback(
    async (request: Pending): Promise<Outcome> => {
      const outcome = await outcomeOf(request);
      return request.route === 'agent' && request.interaction.event === 'reject'
        ? rejectOutcome(outcome)
        : outcome;
    },
    [outcomeOf],
  );

  const send = useCallback(
    async (request: Pending) => {
      busy.current = true;
      setSending(true);
      pending.current = request;
      setUnsentReason(null);
      const outcome = await answerOf(request);
      if (isTerminal(outcome)) pending.current = null;
      const rejected = request.route === 'agent' && outcome.kind === 'reject_recorded';
      if (!rejected && isTerminal(outcome)) setUnsentReason(reasonOf(request));
      if ((settlesOffer(outcome) || rejected) && request.offerKey !== null) {
        answered.current = new Set([...answered.current, request.offerKey]);
        setAnsweredOffers(answered.current);
      }
      setRetryable(pending.current !== null);
      void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
      commanded(startsRun(outcome));
      announce(outcome, request.summary);
      busy.current = false;
      setSending(false);
    },
    [announce, answerOf, client, commanded, sessionId],
  );

  /** The server-written summary the last read lists for exactly this offer of the card, if any. */
  const knownSummary = useCallback(
    (elementId: string, offer: ActionRef): string | null => {
      const known = client.getQueryData(sessionActionsQuery(sessionId).queryKey);
      const listed = known?.offers.find(
        (candidate) => candidate.elementId === elementId && sameOffer(candidate, offer),
      );
      return listed?.summary ?? null;
    },
    [client, sessionId],
  );

  /** A block the last read of the session's actions shows for this card, if it still applies. */
  const knownBlock = useCallback(
    (elementId: string, offer: ActionRef, offerKey: string): OfferBlock | null => {
      if (answered.current.has(offerKey)) return 'answered';
      const known = client.getQueryData(sessionActionsQuery(sessionId).queryKey);
      if (known?.surfaceRev !== store.get()?.rev) return null;
      const listed = known?.offers.find(
        (candidate) => candidate.elementId === elementId && sameOffer(candidate, offer),
      );
      return listed?.blocked ?? null;
    },
    [client, sessionId, store],
  );

  /** Why the card's action takes no reject here: it was requested before, whatever became of it. */
  const knownRequest = useCallback(
    (elementId: string, offer: ActionRef): Outcome | null => {
      const known = client.getQueryData(sessionActionsQuery(sessionId).queryKey);
      if (known === undefined || known.surfaceRev !== store.get()?.rev) return null;
      const listed = known.offers.find(
        (candidate) => candidate.elementId === elementId && sameOffer(candidate, offer),
      );
      if (listed?.blocked !== 'already_requested') return null;
      return {
        kind: 'reject_settled',
        why: refusalOf(listed, known.actions) ?? NOT_ACCEPTED,
        waiting: known.actions.some(
          (record) => record.status === 'pending_approval' && sameOffer(record, offer),
        ),
      };
    },
    [client, sessionId, store],
  );

  /** The card offers something else than what the person chose, so nothing is sent. */
  const refuseChanged = useCallback(() => {
    void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
    commanded();
    announce({ kind: 'stale' });
  }, [announce, client, commanded, sessionId]);

  /** Sends the offer on the stored surface, with the key of an earlier try of the same request. */
  const sendAction = useCallback(
    (surface: Surface, elementId: string, offer: ActionRef, summary: string | null) => {
      const draft = {
        surfaceId: surface.surfaceId,
        elementId,
        args: offer.args,
        surfaceRev: surface.rev,
      };
      const previous = pending.current;
      const idempotencyKey =
        previous?.route === 'action' && sameRequest(draft, previous.body)
          ? previous.body.idempotencyKey
          : globalThis.crypto.randomUUID();
      void send({
        route: 'action',
        body: { idempotencyKey, ...draft },
        offerKey: offerKeyOf(surface, offer),
        summary,
      });
    },
    [send],
  );

  const dispatch = useCallback(
    (interaction: Interaction) => {
      if (interaction.route === 'data') return;
      if (busy.current) {
        announce({ kind: 'busy' });
        return;
      }
      const surface = store.get();
      const offer = offerAt(surface, interaction.elementId);
      const offerKey = surface !== null && offer !== null ? offerKeyOf(surface, offer) : null;

      if (interaction.route === 'agent' && interaction.event === 'reject') {
        if (offer === null) {
          announce({ kind: 'gone' });
          return;
        }
        const settled = knownRequest(interaction.elementId, offer);
        if (settled !== null) {
          announce(settled);
          return;
        }
        setDecline(NOT_DECLINED);
        setRejection({
          interaction,
          source: 'card',
          requestId: null,
          offer,
          summary: knownSummary(interaction.elementId, offer),
        });
        return;
      }

      if (interaction.route === 'agent') {
        const previous = pending.current;
        const retried =
          previous?.route === 'agent' && sameInteraction(previous.interaction, interaction);
        void send({
          route: 'agent',
          interaction: retried
            ? { ...interaction, clientEventId: previous.interaction.clientEventId }
            : interaction,
          offerKey: null,
          summary: null,
        });
        return;
      }

      if (surface === null || offer === null || offerKey === null) {
        announce({ kind: 'gone' });
        return;
      }
      const block = knownBlock(interaction.elementId, offer, offerKey);
      if (block !== null) {
        announce({ kind: 'blocked', reason: block });
        return;
      }
      const { elementId } = interaction;
      const summary = knownSummary(elementId, offer);
      if (interaction.event !== 'approve') {
        sendAction(surface, elementId, offer, summary);
        return;
      }
      if (summary === null) {
        refuseChanged();
        return;
      }
      setApproval({
        elementId,
        surfaceRev: surface.rev,
        offer,
        summary,
        reason: rationaleOf(surface, elementId),
      });
    },
    [announce, knownBlock, knownRequest, knownSummary, refuseChanged, send, sendAction, store],
  );

  const confirmApprove = useCallback(() => {
    if (approval === null || busy.current) return;
    setApproval(null);
    const surface = store.get();
    const offer = offerAt(surface, approval.elementId);
    if (
      surface === null ||
      offer === null ||
      surface.rev !== approval.surfaceRev ||
      !sameOffer(offer, approval.offer)
    ) {
      refuseChanged();
      return;
    }
    sendAction(surface, approval.elementId, offer, approval.summary);
  }, [approval, refuseChanged, sendAction, store]);

  const cancelApprove = useCallback(() => {
    setApproval(null);
    // Being asked for a description again, the card can be decided again; nothing else changes.
    setDescribed((now) => ({ ...now, attempt: now.attempt + 1 }));
  }, []);

  /** The actions panel's reject of a request waiting for approval, sent as its card's event. */
  const requestReject = useCallback(
    (record: ActionRecord) => {
      if (busy.current) {
        announce({ kind: 'busy' });
        return;
      }
      const surface = store.get();
      const offer = offerAt(surface, record.elementId);
      if (surface === null || offer === null) {
        announce({ kind: 'gone' });
        return;
      }
      if (!sameOffer(offer, record)) {
        refuseChanged();
        return;
      }
      setRejection({
        interaction: {
          surfaceId: surface.surfaceId,
          rev: surface.rev,
          elementId: record.elementId,
          event: 'reject',
          route: 'agent',
          payload: { actionId: record.actionId },
          clientEventId: globalThis.crypto.randomUUID(),
        },
        source: 'panel',
        requestId: record.id,
        offer: { actionId: record.actionId, args: record.args },
        summary: record.summary,
      });
    },
    [announce, refuseChanged, store],
  );

  /** Stores the rejection of a proposal nobody requested; the dialog keeps the reason until then. */
  const sendDecline = useCallback(
    async ({ offer, summary }: PendingRejection, interaction: Interaction, reason: string) => {
      busy.current = true;
      const sent = { interaction, reason };
      setDecline({ sending: true, sent, problem: null });
      let problem: DeclineProblem | null = null;
      try {
        await declineProposal(sessionId, interaction);
      } catch (error) {
        const fresh = await freshActions().catch(() => null);
        if (fresh === null || !isStored(interaction, offer, reason, fresh)) {
          problem = declineProblem(error, interaction, offer, fresh);
        }
      }
      busy.current = false;
      setDecline(problem === null ? NOT_DECLINED : { sending: false, sent, problem });
      void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
      commanded();
      if (problem !== null) return;
      const surface = store.get();
      if (surface !== null) {
        answered.current = new Set([...answered.current, offerKeyOf(surface, offer)]);
        setAnsweredOffers(answered.current);
      }
      setRejection(null);
      setUnsentReason(null);
      announce({ kind: 'proposal_rejected' }, summary);
    },
    [announce, client, commanded, freshActions, sessionId, store],
  );

  const confirmDecline = useCallback(
    (chosen: PendingRejection, reason: string) => {
      const { sent } = decline;
      if (sent !== null && sent.reason === reason) {
        void sendDecline(chosen, sent.interaction, reason);
        return;
      }
      const surface = store.get();
      const offer = offerAt(surface, chosen.interaction.elementId);
      if (surface === null || offer === null || !sameOffer(offer, chosen.offer)) {
        setDecline({ ...decline, problem: cardChanged() });
        return;
      }
      const interaction: Interaction = {
        ...chosen.interaction,
        surfaceId: surface.surfaceId,
        // The card still offers what the person chose, whatever else in the view has changed.
        rev: surface.rev,
        payload: { actionId: offer.actionId, reason },
        clientEventId: globalThis.crypto.randomUUID(),
      };
      void sendDecline(chosen, interaction, reason);
    },
    [decline, sendDecline, store],
  );

  const confirmReject = useCallback(
    (reason: string) => {
      if (rejection === null || busy.current) return;
      if (rejection.source === 'card') {
        confirmDecline(rejection, reason);
        return;
      }
      setRejection(null);
      const surface = store.get();
      const offer = offerAt(surface, rejection.interaction.elementId);
      if (surface === null || offer === null) {
        setUnsentReason(reason);
        announce({ kind: 'gone' });
        return;
      }
      if (!sameOffer(offer, rejection.offer)) {
        setUnsentReason(reason);
        refuseChanged();
        return;
      }
      const interaction: Interaction = {
        ...rejection.interaction,
        payload: { actionId: offer.actionId, reason: reason.trim() },
      };
      const previous = pending.current;
      const retried =
        previous?.route === 'agent' && sameInteraction(previous.interaction, interaction);
      void send({
        route: 'agent',
        interaction: retried
          ? { ...interaction, clientEventId: previous.interaction.clientEventId }
          : interaction,
        offerKey: offerKeyOf(surface, offer),
        summary: rejection.summary,
      });
    },
    [announce, confirmDecline, refuseChanged, rejection, send, store],
  );

  // A request can settle, and another person can decide the proposal, while a reason is typed.
  const { data: settledMeanwhile = null } = useQuery({
    ...sessionActionsQuery(sessionId),
    enabled: false,
    select: (known) => {
      if (rejection === null || decline.sending) return null;
      const { sent } = decline;
      const stored = rejectionOf(rejection.interaction.elementId, rejection.offer, known);
      // The person's own rejection, whose answer got lost: the same request gets it again.
      if (sent !== null && stored?.decisionReason === sent.reason) return null;
      return rejectionEnd(rejection, known);
    },
  });
  const { problem } = decline;
  const rejectEnded = settledMeanwhile ?? (problem?.final === true ? problem.words : null);

  const cancelReject = useCallback(() => {
    if (rejection === null || decline.sending) return;
    setRejection(null);
    setDecline(NOT_DECLINED);
    if (decline.sent !== null) {
      announce({ kind: problem?.unknown === true ? 'result_not_known' : 'reject_not_stored' });
      return;
    }
    // The card already shows its own "sent" text; a new look and the notice say otherwise. A
    // settled request has no button left in the panel, so the notice takes the focus there too.
    if (rejection.source === 'card' || rejectEnded !== null) announce({ kind: 'reject_cancelled' });
  }, [announce, decline, problem, rejectEnded, rejection]);

  const retry = useCallback(() => {
    const request = pending.current;
    if (request !== null && !busy.current) void send(request);
  }, [send]);

  /** The server-written summary of an offer the card may still send, or why it may not. */
  const describeAction = useCallback(
    async (action: ActionRef): Promise<string | { unavailable: string } | null> => {
      const surface = store.get();
      if (surface === null) return null;
      let actions = await client.query(sessionActionsQuery(sessionId));
      if (actions.surfaceRev !== surface.rev) actions = await freshActions();
      const offer = actions.offers.find((candidate) => sameOffer(candidate, action));
      if (offer === undefined) return { unavailable: NOT_ACCEPTED };
      const isAnswered = answered.current.has(offerKeyOf(surface, action));
      const unavailable = refusalOf(offer, actions.actions, isAnswered);
      return unavailable === null ? offer.summary : { unavailable };
    },
    [client, freshActions, sessionId, store],
  );

  // A request can settle while the page is open: the cards then look again, like "Server check".
  const { data: refusals = '' } = useQuery({
    ...sessionActionsQuery(sessionId),
    enabled: false,
    select: allRefusals,
  });
  const [shownRefusals, setShownRefusals] = useState(refusals);
  if (refusals !== shownRefusals) {
    setShownRefusals(refusals);
    setDescribed((now) => ({ ...now, attempt: now.attempt + 1 }));
  }

  // A new identity per attempt makes the cards ask again without mounting them again, so a draft
  // keeps its text.
  const { attempt } = described;
  const commands = useMemo(
    () => ({
      dispatch,
      describeAction: async (action: ActionRef) => {
        try {
          return await describeAction(action);
        } catch (error) {
          setDescribed((now) => (now.attempt === attempt ? { attempt, failed: true } : now));
          throw error;
        }
      },
    }),
    [dispatch, describeAction, attempt],
  );

  const describeAgain = useCallback(() => {
    void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
    setDescribed((now) => ({ attempt: now.attempt + 1, failed: false }));
  }, [client, sessionId]);

  const rejecting = useMemo(
    () => ({
      rejection,
      ended: rejectEnded,
      /** Why the last try was not stored, while the same dialog can still send another. */
      problem: rejectEnded === null ? (problem?.words ?? null) : null,
      sending: decline.sending,
      requestReject,
      confirmReject,
      cancelReject,
    }),
    [rejection, rejectEnded, problem, decline, requestReject, confirmReject, cancelReject],
  );
  const approving = useMemo(
    () => ({ approval, confirmApprove, cancelApprove }),
    [approval, confirmApprove, cancelApprove],
  );

  return {
    commands,
    notice,
    retryable,
    sending,
    retry,
    rejecting,
    /** The reason of a reject that did not go through, for the person to copy. */
    unsentReason,
    approving,
    answeredOffers,
    /** A card could not learn what its action would do, because the read failed. */
    describeFailed: described.failed,
    describeAgain,
  };
}
