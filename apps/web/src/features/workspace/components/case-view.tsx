'use client';

import type { SurfaceOrigin } from '@caselens/contracts';
import { SurfaceRenderer, type RendererHost, type SessionState } from '@caselens/renderer';
import type { ComponentProps } from 'react';

import { Button } from '@/shared/ui/button';

import type { Author } from '../message-author';
import { isActiveRun } from '../session-stream';
import { SURFACE_CAPTIONS } from '../surface-origin';
import type { RunCommands } from '../use-run-commands';

/** The shape of a view that is on its way; it does not move, with or without reduced motion. */
const StillBars = () => (
  <div aria-hidden="true" className="flex flex-col gap-3.5" data-testid="still-bars">
    <div className="h-4 w-11/12 rounded-control bg-line" />
    <div className="h-4 w-3/4 rounded-control bg-line" />
    <div className="h-4 w-5/6 rounded-control bg-line" />
  </div>
);

export const CaseViewLoading = () => (
  <div className="flex flex-col gap-4">
    <p className="text-body text-ink2">Loading the case…</p>
    <StillBars />
  </div>
);

export interface CaseViewProps {
  readonly run: SessionState['run'];
  /** Who works in the present run, as far as its events prove it. */
  readonly author: Author;
  readonly published: boolean;
  readonly origin: SurfaceOrigin | null;
  /** Changes when the cards must show only what the server says. */
  readonly generation: number;
  readonly store: ComponentProps<typeof SurfaceRenderer>['store'];
  readonly host: RendererHost;
  readonly commands: RunCommands;
}

export function CaseView({
  run,
  author,
  published,
  origin,
  generation,
  store,
  host,
  commands,
}: CaseViewProps) {
  const active = isActiveRun(run?.status);
  const interrupted = run?.status === 'interrupted';
  const caption = origin === null ? null : SURFACE_CAPTIONS[origin];
  // The last answer came without the model, so it may still be off: name nobody.
  const modelOff = author === 'caselens' || origin === 'template_model_off';

  return (
    <div className="flex flex-col gap-4">
      {run?.status === 'failed' || interrupted ? (
        <div className="flex flex-wrap items-center gap-3 rounded-control border-[1.5px] border-bad bg-sheet p-3 text-body text-ink">
          <p>
            {run.errorMessage ??
              (interrupted ? 'The run was interrupted. You can retry it.' : 'The run failed.')}
          </p>
          {interrupted ? (
            // Where the activity pane is beside it, that pane's button is enough.
            <Button
              size="small"
              className="three-panes:hidden"
              disabled={commands.retrying}
              onClick={commands.retry}
            >
              Retry run
            </Button>
          ) : null}
        </div>
      ) : null}
      {published ? (
        <>
          {active ? (
            <p className="text-body text-ink">
              {modelOff ? 'A new view is being made.' : 'The agent is working on a new view.'}
            </p>
          ) : null}
          {caption === null ? null : (
            <p className="text-body text-ink2" data-testid="case-view-caption">
              {caption}
            </p>
          )}
          <SurfaceRenderer key={generation} store={store} host={host} />
        </>
      ) : active ? (
        <>
          <p className="text-body text-ink">
            {modelOff
              ? 'The case view is being made.'
              : 'The agent is building the case view. Nothing is shown until the server accepts it.'}
          </p>
          <StillBars />
        </>
      ) : (
        <div className="text-body text-ink2">
          <p>No case view yet.</p>
          <p>Ask the agent a question to start.</p>
        </div>
      )}
    </div>
  );
}
