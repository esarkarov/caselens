'use client';

import type { ActionRef, ActionRequest, Interaction } from '@caselens/contracts';
import type { SurfaceStore } from '@caselens/renderer';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';

import { actionKeys, requestAction, sessionActionsQuery } from './action-queries';
import { canonicalJson } from './canonical-json';
import {
  actionConflict,
  errorOutcome,
  interactionConflict,
  isTerminal,
  offerAt,
  offerKeyOf,
  recordOutcome,
  sameOffer,
  settlesOffer,
  type OfferBlock,
  type Outcome,
} from './command-outcome';
import { sendInteraction, snapshotQuery } from './queries';

type Pending =
  | { readonly route: 'action'; readonly body: ActionRequest; readonly offerKey: string }
  | {
      readonly route: 'agent';
      readonly interaction: Interaction;
      readonly offerKey: string | null;
    };

export interface CommandNotice {
  /** Grows with every notice, so the same outcome twice is still announced. */
  readonly id: number;
  readonly outcome: Outcome;
}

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
 * `commanded` refreshes the snapshot and follows any run the command started.
 */
export function useWorkspaceCommands(
  sessionId: string,
  store: SurfaceStore,
  commanded: () => void,
) {
  const client = useQueryClient();
  const [notice, setNotice] = useState<CommandNotice | null>(null);
  const [generation, setGeneration] = useState(0);
  const [retryable, setRetryable] = useState(false);
  const [sending, setSending] = useState(false);
  const pending = useRef<Pending | null>(null);
  const answered = useRef(new Set<string>());
  const busy = useRef(false);

  const announce = useCallback((outcome: Outcome) => {
    setNotice((previous) => ({ id: (previous?.id ?? 0) + 1, outcome }));
    // Cards keep what they showed after a click; a fresh mount shows only what the server says.
    setGeneration((value) => value + 1);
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

  const send = useCallback(
    async (request: Pending) => {
      busy.current = true;
      setSending(true);
      pending.current = request;
      const outcome = await outcomeOf(request);
      if (isTerminal(outcome)) pending.current = null;
      const rejected = request.route === 'agent' && outcome.kind === 'agent_started';
      if ((settlesOffer(outcome) || rejected) && request.offerKey !== null) {
        answered.current.add(request.offerKey);
      }
      setRetryable(pending.current !== null);
      void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
      commanded();
      announce(outcome);
      busy.current = false;
      setSending(false);
    },
    [announce, client, commanded, outcomeOf, sessionId],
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

      if (interaction.route === 'agent') {
        const previous = pending.current;
        const retried =
          previous?.route === 'agent' && sameInteraction(previous.interaction, interaction);
        void send({
          route: 'agent',
          interaction: retried
            ? { ...interaction, clientEventId: previous.interaction.clientEventId }
            : interaction,
          offerKey: interaction.event === 'reject' ? offerKey : null,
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
      const draft = {
        surfaceId: surface.surfaceId,
        elementId: interaction.elementId,
        args: offer.args,
        surfaceRev: surface.rev,
      };
      const previous = pending.current;
      const idempotencyKey =
        previous?.route === 'action' && sameRequest(draft, previous.body)
          ? previous.body.idempotencyKey
          : globalThis.crypto.randomUUID();
      void send({ route: 'action', body: { idempotencyKey, ...draft }, offerKey });
    },
    [announce, knownBlock, send, store],
  );

  const retry = useCallback(() => {
    const request = pending.current;
    if (request !== null && !busy.current) void send(request);
  }, [send]);

  /** The server-written summary of an offer the card may still send, or null. */
  const describeAction = useCallback(
    async (action: ActionRef): Promise<string | null> => {
      const surface = store.get();
      if (surface === null || answered.current.has(offerKeyOf(surface, action))) return null;
      let actions = await client.query(sessionActionsQuery(sessionId));
      if (actions.surfaceRev !== surface.rev) actions = await freshActions();
      const offer = actions.offers.find((candidate) => sameOffer(candidate, action));
      return offer?.blocked === null ? offer.summary : null;
    },
    [client, freshActions, sessionId, store],
  );

  const commands = useMemo(() => ({ dispatch, describeAction }), [dispatch, describeAction]);

  return { commands, notice, generation, retryable, sending, retry };
}
