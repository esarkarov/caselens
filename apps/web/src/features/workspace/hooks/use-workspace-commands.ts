'use client';

import type { ActionRecord, ActionRef, Interaction, Surface } from '@caselens/contracts';
import type { SurfaceStore } from '@caselens/renderer';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';

import { actionKeys, sessionActionsQuery } from '@/entities/session';
import { offerAt, offerKeyOf, rejectionOf, sameOffer } from '@/entities/session/rules';

import type { CommandDraft } from '../models/command-draft';
import type { CommandNotice } from '../models/command-notice';
import type { OfferBlock, Outcome } from '../models/command-outcome';
import { createWorkspaceCommandService } from '../services/create-workspace-command-service';
import type { SentCommand } from '../services/workspace-command-service';
import { cardChanged, UNEXPECTED_PROBLEM, type DeclineProblem } from '../utils/decline-problem';
import { isTerminal, startsRun } from '../utils/explain-command';
import { listedOffer } from '../utils/listed-offer';
import { allRefusals, NOT_ACCEPTED, refusalOf } from '../utils/offer-refusal';
import { rejectionEnd, type PendingRejection } from '../utils/rejection-end';
import { rationaleOf, reasonOf, replyTextOf } from '../utils/request-content';
import type { BeforeRun } from './use-run-question';

/** An action waiting for the person's confirmation; nothing was sent for it. */
export type PendingApproval = {
  readonly elementId: string;
  /** What the person saw when they chose the button; another view or offer by now is not it. */
  readonly surfaceRev: number;
  readonly offer: ActionRef;
} & (
  | {
      readonly kind: 'action';
      readonly summary: string;
      /** The agent's own words, from the card. */
      readonly reason: string | null;
    }
  | { readonly kind: 'reply'; readonly summary: string | null; readonly text: string }
);

/** What is on its way. */
interface Sending {
  /** The waiting request that it rejects. */
  readonly rejects: string | null;
  /** The action that the person confirmed; its dialog waits for the answer. */
  readonly approves: PendingApproval | null;
  /** The offer that it decides, by `offerKeyOf`. */
  readonly offerKey: string | null;
}

/** A command that belongs to no dialog and no waiting request. */
const ON_ITS_OWN: Omit<Sending, 'offerKey'> = { rejects: null, approves: null };

/** The rejection of a proposal whose dialog stays open until the server has stored it. */
interface Decline {
  readonly sending: { readonly offerKey: string | null; readonly summary: string | null } | null;
  /** What was sent last, so that the same reason goes out again as the same request. */
  readonly sent: { readonly interaction: Interaction; readonly reason: string } | null;
  readonly problem: DeclineProblem | null;
}

const NOT_DECLINED: Decline = { sending: null, sent: null, problem: null };

/**
 * Sends what the case view dispatches and says honestly what the server answered.
 * `commanded` refreshes the snapshot and follows any run the command started; it is told whether
 * the server accepted one. `beforeRun` may ask before a command that starts a run, and `accepted`
 * is told what such a command brought to the server.
 */
export function useWorkspaceCommands(
  sessionId: string,
  store: SurfaceStore,
  commanded: (runStarted?: boolean) => void,
  beforeRun: BeforeRun,
  accepted: (interaction: Interaction) => void,
) {
  const client = useQueryClient();
  const [service] = useState(() => createWorkspaceCommandService(client, sessionId, store));
  const [notice, setNotice] = useState<CommandNotice | null>(null);
  const [retryable, setRetryable] = useState(false);
  const notices = useRef(0);
  const [sending, setSending] = useState<Sending | null>(null);
  /** The offer that was just answered, until the list of actions that still shows it is read again. */
  const [rereading, setRereading] = useState<string | null>(null);
  const [rejection, setRejection] = useState<PendingRejection | null>(null);
  const [decline, setDecline] = useState(NOT_DECLINED);
  /** The dialog of the rejection on its way was closed, so the page has to say what became of it. */
  const closedEarly = useRef(false);
  const [unsentReason, setUnsentReason] = useState<string | null>(null);
  const [reasonInDoubt, setReasonInDoubt] = useState<string | null>(null);
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  const [described, setDescribed] = useState({ attempt: 0, failed: false });
  /** A copy for rendering; the service answers a click that comes before the next render. */
  const [answeredOffers, setAnsweredOffers] = useState(service.answered);

  const announce = useCallback((outcome: Outcome, summary: string | null = null) => {
    notices.current += 1;
    setNotice({ id: notices.current, outcome, summary });
    // Cards keep what they showed after a click until they are asked to look again.
    setDescribed((now) => ({ ...now, attempt: now.attempt + 1 }));
  }, []);

  /** Being asked for a description again, a card can be used again; nothing else changes. */
  const unlockCards = useCallback(() => {
    setDescribed((now) => ({ ...now, attempt: now.attempt + 1 }));
  }, []);

  const describeAgain = useCallback(() => {
    void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
    setDescribed((now) => ({ attempt: now.attempt + 1, failed: false }));
  }, [client, sessionId]);

  const freshActions = useCallback(
    () => client.query({ ...sessionActionsQuery(sessionId), staleTime: 0 }),
    [client, sessionId],
  );

  const report = useCallback(
    ({ request, outcome }: SentCommand) => {
      const rejected = request.route === 'agent' && outcome.kind === 'reject_recorded';
      if (!rejected && isTerminal(outcome)) setUnsentReason(reasonOf(request));
      setAnsweredOffers(service.answered);
      const { offerKey } = request;
      setRereading(offerKey);
      void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) }).finally(() => {
        setRereading((now) => (now === offerKey ? null : now));
      });
      if (request.route === 'agent' && startsRun(outcome)) accepted(request.interaction);
      commanded(startsRun(outcome));
      announce(outcome, request.summary);
    },
    [accepted, announce, client, commanded, service, sessionId],
  );

  const run = useCallback(
    async (start: () => Promise<SentCommand | null>, what: Sending, again = false) => {
      setSending(what);
      let wentOut = false;
      try {
        const started = start();
        // Without a new key nothing goes out, and an earlier reason stays to be copied.
        wentOut = service.busy;
        if (wentOut) {
          setUnsentReason(null);
          setReasonInDoubt(null);
          // What is said of an earlier command must not be read as the answer to this one. A retry
          // keeps its button and the words that explain it.
          setNotice((now) => (again && now !== null && !isTerminal(now.outcome) ? now : null));
          if (!again) setRetryable(false);
        }
        const sent = await started;
        if (sent !== null) report(sent);
      } catch (error) {
        // Without a result nothing else reads the actions again or unlocks the cards.
        describeAgain();
        if (wentOut) announce({ kind: 'unexpected' });
        throw error;
      } finally {
        setRetryable(service.canRetry);
        setSending(null);
        if (what.approves !== null) setApproval(null);
      }
    },
    [announce, describeAgain, report, service],
  );

  const send = useCallback(
    (draft: CommandDraft, what = ON_ITS_OWN) => {
      if (!service.busy) {
        void run(() => service.send(draft), { ...what, offerKey: draft.offerKey });
      }
    },
    [run, service],
  );

  /** The server-written summary the last read lists for exactly this offer of the card, if any. */
  const knownSummary = useCallback(
    (elementId: string, offer: ActionRef): string | null => {
      const known = client.getQueryData(sessionActionsQuery(sessionId).queryKey);
      return listedOffer(known, elementId, offer)?.summary ?? null;
    },
    [client, sessionId],
  );

  /** A block the last read of the session's actions shows for this card, if it still applies. */
  const knownBlock = useCallback(
    (elementId: string, offer: ActionRef, offerKey: string): OfferBlock | null => {
      if (service.answered.has(offerKey)) return 'answered';
      const known = client.getQueryData(sessionActionsQuery(sessionId).queryKey);
      if (known?.surfaceRev !== store.get()?.rev) return null;
      return listedOffer(known, elementId, offer)?.blocked ?? null;
    },
    [client, service, sessionId, store],
  );

  /** Why the card's action takes no reject here: it was requested before, whatever became of it. */
  const knownRequest = useCallback(
    (elementId: string, offer: ActionRef): Outcome | null => {
      const known = client.getQueryData(sessionActionsQuery(sessionId).queryKey);
      if (known === undefined || known.surfaceRev !== store.get()?.rev) return null;
      const listed = listedOffer(known, elementId, offer);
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

  /** Sends the offer on the stored surface. */
  const sendAction = useCallback(
    (
      surface: Surface,
      elementId: string,
      offer: ActionRef,
      summary: string | null,
      approves: PendingApproval | null = null,
    ) => {
      send(
        {
          route: 'action',
          body: {
            surfaceId: surface.surfaceId,
            elementId,
            args: offer.args,
            surfaceRev: surface.rev,
          },
          offerKey: offerKeyOf(surface, offer),
          summary,
        },
        { ...ON_ITS_OWN, approves },
      );
    },
    [send],
  );

  const dispatch = useCallback(
    (interaction: Interaction) => {
      if (interaction.route === 'data') return;
      if (service.busy) {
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
        beforeRun(
          () => {
            send({ route: 'agent', interaction, offerKey: null, summary: null });
          },
          { carried: interaction, onStay: unlockCards },
        );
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
      const asked = { elementId, surfaceRev: surface.rev, offer };
      const text = replyTextOf(offer);
      if (text !== null) {
        setApproval({ ...asked, kind: 'reply', summary, text });
        return;
      }
      if (interaction.event !== 'approve') {
        sendAction(surface, elementId, offer, summary);
        return;
      }
      if (summary === null) {
        refuseChanged();
        return;
      }
      setApproval({
        ...asked,
        kind: 'action',
        summary,
        reason: rationaleOf(surface, elementId),
      });
    },
    [
      announce,
      beforeRun,
      knownBlock,
      knownRequest,
      knownSummary,
      refuseChanged,
      send,
      sendAction,
      service,
      store,
      unlockCards,
    ],
  );

  const confirmApprove = useCallback(() => {
    if (approval === null || service.busy) return;
    const surface = store.get();
    const offer = offerAt(surface, approval.elementId);
    if (
      surface === null ||
      offer === null ||
      surface.rev !== approval.surfaceRev ||
      !sameOffer(offer, approval.offer)
    ) {
      setApproval(null);
      refuseChanged();
      return;
    }
    sendAction(surface, approval.elementId, offer, approval.summary, approval);
  }, [approval, refuseChanged, sendAction, service, store]);

  const cancelApprove = useCallback(() => {
    setApproval(null);
    // The dialog allows this once the answer is slow. The request goes on, so its card stays locked.
    if (!service.busy) unlockCards();
  }, [service, unlockCards]);

  /** The actions panel's reject of a request waiting for approval, sent as its card's event. */
  const requestReject = useCallback(
    (record: ActionRecord) => {
      if (service.busy) {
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
      const askReason = () => {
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
      };
      beforeRun(askReason, { confirmLabel: 'Continue' });
    },
    [announce, beforeRun, refuseChanged, service, store],
  );

  /** Says on the page why a rejection whose dialog is closed was not stored, or may have been. */
  const reportDecline = useCallback(
    (problem: DeclineProblem | null) => {
      if (problem === UNEXPECTED_PROBLEM) {
        announce({ kind: 'unexpected' });
        return;
      }
      const known = problem !== null && !problem.unknown;
      announce({ kind: known ? 'reject_not_stored' : 'result_not_known' });
    },
    [announce],
  );

  /** The dialog shows the problem, or the page does if the person has closed it meanwhile. */
  const showDeclineProblem = useCallback(
    (sent: NonNullable<Decline['sent']>, problem: DeclineProblem) => {
      if (!closedEarly.current) {
        setDecline({ sending: null, sent, problem });
        return;
      }
      setDecline(NOT_DECLINED);
      (problem.unknown ? setReasonInDoubt : setUnsentReason)(sent.reason);
      reportDecline(problem);
    },
    [reportDecline],
  );

  /** Stores the rejection of a proposal nobody requested; the dialog keeps the reason until then. */
  const sendDecline = useCallback(
    async ({ offer, summary }: PendingRejection, interaction: Interaction, reason: string) => {
      const sent = { interaction, reason };
      const surface = store.get();
      const offerKey = surface === null ? null : offerKeyOf(surface, offer);
      closedEarly.current = false;
      setNotice(null);
      setDecline({ sending: { offerKey, summary }, sent, problem: null });
      try {
        const result = await service.decline({ interaction, offer, reason });
        if (result === null) return;
        const { problem } = result;
        void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
        commanded();
        if (problem !== null) {
          showDeclineProblem(sent, problem);
          return;
        }
        setDecline(NOT_DECLINED);
        setAnsweredOffers(service.answered);
        setRejection(null);
        setUnsentReason(null);
        setReasonInDoubt(null);
        announce({ kind: 'proposal_rejected' }, summary);
      } catch (error) {
        // The dialog keeps the reason, and the same request can go again.
        showDeclineProblem(sent, UNEXPECTED_PROBLEM);
        void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
        throw error;
      }
    },
    [announce, client, commanded, service, sessionId, showDeclineProblem, store],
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
      if (rejection === null || service.busy) return;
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
      send(
        {
          route: 'agent',
          interaction: {
            ...rejection.interaction,
            payload: { actionId: offer.actionId, reason: reason.trim() },
          },
          offerKey: offerKeyOf(surface, offer),
          summary: rejection.summary,
        },
        { ...ON_ITS_OWN, rejects: rejection.requestId },
      );
    },
    [announce, confirmDecline, refuseChanged, rejection, send, service, store],
  );

  // A request can settle, and another person can decide the proposal, while a reason is typed.
  const { data: settledMeanwhile = null } = useQuery({
    ...sessionActionsQuery(sessionId),
    enabled: false,
    select: (known) => {
      if (rejection === null || decline.sending !== null) return null;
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
    if (rejection === null) return;
    setRejection(null);
    if (decline.sending !== null) {
      // The dialog allows this once the answer is slow. The request goes on.
      closedEarly.current = true;
      return;
    }
    setDecline(NOT_DECLINED);
    if (decline.sent !== null) {
      reportDecline(problem);
      return;
    }
    // The card already shows its own "sent" text; a new look and the notice say otherwise. A
    // settled request has no button left in the panel, so the notice takes the focus there too.
    if (rejection.source === 'card' || rejectEnded !== null) announce({ kind: 'reject_cancelled' });
  }, [announce, decline, problem, rejectEnded, rejection, reportDecline]);

  const retry = useCallback(() => {
    if (service.busy || !service.canRetry) return;
    const again = () => {
      if (service.busy) return;
      void run(() => service.retry(), { ...ON_ITS_OWN, offerKey: service.pendingOfferKey }, true);
    };
    const carried = service.pendingInteraction;
    if (carried === null) again();
    else beforeRun(again, { carried });
  }, [beforeRun, run, service]);

  /** The server-written summary of an offer the card may still send, or why it may not. */
  const describeAction = useCallback(
    async (action: ActionRef): Promise<string | { unavailable: string } | null> => {
      const surface = store.get();
      if (surface === null) return null;
      let actions = await client.query(sessionActionsQuery(sessionId));
      if (actions.surfaceRev !== surface.rev) actions = await freshActions();
      const offer = actions.offers.find((candidate) => sameOffer(candidate, action));
      if (offer === undefined) return { unavailable: NOT_ACCEPTED };
      const isAnswered = service.answered.has(offerKeyOf(surface, action));
      const unavailable = refusalOf(offer, actions.actions, isAnswered);
      return unavailable === null ? offer.summary : { unavailable };
    },
    [client, freshActions, service, sessionId, store],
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

  const rejecting = useMemo(
    () => ({
      rejection,
      ended: rejectEnded,
      /** Why the last try was not stored, while the same dialog can still send another. */
      problem: rejectEnded === null ? (problem?.words ?? null) : null,
      problemUnknown: problem?.unknown ?? false,
      sending: decline.sending !== null,
      /** The rejection on its way whose dialog was closed, so the page has to say so. */
      inProgress: rejection === null ? decline.sending : null,
      requestReject,
      confirmReject,
      cancelReject,
    }),
    [rejection, rejectEnded, problem, decline, requestReject, confirmReject, cancelReject],
  );
  const approves = sending?.approves ?? null;
  const approving = useMemo(
    () => ({
      approval,
      sending: approval !== null && approves !== null,
      /** The action on its way whose dialog was closed, so the page has to say that it runs. */
      inProgress: approval === null ? approves : null,
      confirmApprove,
      cancelApprove,
    }),
    [approval, approves, confirmApprove, cancelApprove],
  );

  return {
    commands,
    notice,
    retryable,
    sending: sending !== null,
    /** The waiting request whose rejection is on its way. */
    rejectedRequest: sending?.rejects ?? null,
    retry,
    rejecting,
    /** The reason of a reject that did not go through, for the person to copy. */
    unsentReason,
    /** The same for a reject of which nobody knows whether it went through. */
    reasonInDoubt,
    approving,
    /** The offer whose decision is on its way, by `offerKeyOf`; nobody has to decide it now. */
    offerUnderway: sending?.offerKey ?? decline.sending?.offerKey ?? rereading,
    answeredOffers,
    /** A card could not learn what its action would do, because the read failed. */
    describeFailed: described.failed,
    describeAgain,
  };
}
