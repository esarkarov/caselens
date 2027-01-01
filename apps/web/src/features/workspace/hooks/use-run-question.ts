'use client';

import type { Interaction } from '@caselens/contracts';
import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { UnsentChanges } from '../models/unsent-changes';
import { unsentChanges } from '../utils/passages';

interface RunStart {
  /** What the request sends; a changed text or form that it carries is not lost. */
  readonly carried?: Interaction | null;
  /** The word on the button that goes on, where another dialog follows before the run. */
  readonly confirmLabel?: string;
  readonly onStay?: () => void;
}

interface Asked extends RunStart {
  readonly start: () => void;
  readonly changes: UnsentChanges;
}

/** Calls `start` at once, or after the person agreed that their changes may be replaced. */
export type BeforeRun = (start: () => void, options?: RunStart) => void;

const START_RUN = 'Start run';

/** Asks before a command starts a run that can replace a reply, note or form the person changed. */
export function useRunQuestion() {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const delivered = useRef<Interaction | null>(null);

  /** The server has these answers, so a form that still shows them has nothing unsent. */
  const accepted = useCallback((interaction: Interaction) => {
    delivered.current = interaction;
  }, []);

  const beforeRun = useCallback<BeforeRun>((start, options = {}) => {
    const changes = unsentChanges(options.carried, delivered.current);
    if (Object.values(changes).every((count) => count === 0)) {
      start();
      return;
    }
    setAsked({ ...options, start, changes });
    setOpen(true);
  }, []);

  return {
    beforeRun,
    accepted,
    question: {
      open,
      changes: asked?.changes ?? null,
      confirmLabel: asked?.confirmLabel ?? START_RUN,
      onStay: () => {
        setOpen(false);
        asked?.onStay?.();
      },
      onConfirm: () => {
        flushSync(() => {
          setOpen(false);
        });
        // The closed dialog gives the focus back in a task of its own. A dialog that `start` opens
        // has to come after it, so that its focus returns to the same button.
        setTimeout(() => asked?.start());
      },
    },
  };
}
