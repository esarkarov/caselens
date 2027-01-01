'use client';

import type { SurfaceOrigin } from '@caselens/contracts';
import { SurfaceRenderer, type RendererHost, type SessionState } from '@caselens/renderer';
import { Inbox } from 'lucide-react';
import type { ComponentProps } from 'react';

import { caseViewRegistry } from '@/entities/session';
import { SURFACE_CAPTIONS, type Author } from '@/entities/session/rules';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { Message } from '@/shared/ui/message';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import type { RunCommands } from '../hooks/use-run-commands';
import { isActiveRun } from '../utils/run-status';
import { ViewSkeleton } from './workspace-skeleton';

export interface CaseViewProps {
  readonly run: SessionState['run'];
  /** Who works in the present run, as far as its events prove it. */
  readonly author: Author;
  readonly published: boolean;
  readonly origin: SurfaceOrigin | null;
  readonly store: ComponentProps<typeof SurfaceRenderer>['store'];
  readonly host: RendererHost;
  readonly commands: RunCommands;
}

export function CaseView({ run, author, published, origin, store, host, commands }: CaseViewProps) {
  const active = isActiveRun(run?.status);
  const interrupted = run?.status === 'interrupted';
  const caption = origin === null ? null : SURFACE_CAPTIONS[origin];
  // The last answer came without the model, so it may still be off: name nobody.
  const modelOff = author === 'caselens' || origin === 'template_model_off';

  return (
    <div className="flex flex-col gap-4">
      {run?.status === 'failed' || interrupted ? (
        <Message
          tone="problem"
          {...titleAndDetail(
            run.errorMessage ??
              (interrupted ? 'The run was interrupted. You can retry it.' : 'The run failed.'),
          )}
          action={
            interrupted ? (
              // Where the activity pane is beside it, that pane's button is enough.
              <Button
                size="small"
                className="three-panes:hidden"
                pending={commands.retrying}
                pendingWords="Retrying…"
                onClick={commands.retry}
              >
                Retry run
              </Button>
            ) : null
          }
        />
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
          <SurfaceRenderer store={store} host={host} registry={caseViewRegistry} />
        </>
      ) : active ? (
        <>
          <p className="text-body text-ink">
            {modelOff
              ? 'The case view is being made.'
              : 'The agent is building the case view. Nothing is shown until the server accepts it.'}
          </p>
          <ViewSkeleton />
        </>
      ) : (
        <EmptyState icon={Inbox} detail="Ask the agent a question to start.">
          No case view yet.
        </EmptyState>
      )}
    </div>
  );
}
