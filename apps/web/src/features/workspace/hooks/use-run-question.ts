'use client';

import type { Interaction } from '@caselens/contracts';
import { useCallback, useState } from 'react';
import { flushSync } from 'react-dom';

import { hasUnsentReply } from '../utils/passages';

interface RunStart {
  /** What the request sends; a changed reply whose text it carries is not lost. */
  readonly carried?: Interaction | null;
  /** The word on the button that goes on, where another dialog follows before the run. */
  readonly confirmLabel?: string;
  readonly onStay?: () => void;
}

/** Calls `start` at once, or after the person agreed that their changes may be replaced. */
export type BeforeRun = (start: () => void, options?: RunStart) => void;

const START_RUN = 'Start run';

/** Asks before a command starts a run that can replace a reply the person has changed. */
export function useRunQuestion() {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<RunStart & { readonly start: () => void }>({
    start: () => undefined,
  });

  const beforeRun = useCallback<BeforeRun>((start, options = {}) => {
    if (!hasUnsentReply(options.carried)) {
      start();
      return;
    }
    setAsked({ ...options, start });
    setOpen(true);
  }, []);

  return {
    beforeRun,
    question: {
      open,
      confirmLabel: asked.confirmLabel ?? START_RUN,
      onStay: () => {
        setOpen(false);
        asked.onStay?.();
      },
      onConfirm: () => {
        flushSync(() => {
          setOpen(false);
        });
        // The closed dialog gives the focus back in a task of its own. A dialog that `start` opens
        // has to come after it, so that its focus returns to the same button.
        setTimeout(asked.start);
      },
    },
  };
}
