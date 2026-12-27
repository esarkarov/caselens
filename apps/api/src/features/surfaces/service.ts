import { catalog, PatchError, RevMismatchError, applyPatch } from '@caselens/catalog';
import {
  MAX_SURFACE_ISSUES,
  type Surface,
  type SurfaceIssue,
  type SurfaceOrigin,
  type SurfaceToolResult,
} from '@caselens/contracts';
import type { Database, Executor, Transaction } from '@caselens/db';

import { notFound } from '../../platform/errors';
import type { DatasetsService } from '../datasets';
import type { EventsService } from '../events';
import type { SessionsService } from '../sessions';
import { checkOrderReferences } from './order-references';
import { createSurfacesRepository } from './repository';

export const MAX_SURFACE_BYTES = 262_144;

export interface SurfaceWriteContext {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly runId?: string;
}

const issue = (path: string, code: string, message: string): SurfaceToolResult => ({
  ok: false,
  issues: [{ path, code, message }],
});

const NOT_PATCHABLE = 'not_patchable';
/** The code of the refusal, which the executor does not count as a repair attempt. */
export type NotPatchable = typeof NOT_PATCHABLE;

/** A CaseLens template is only ever replaced whole, so that its author stays true. */
const NOT_PATCHABLE_RESULT = issue(
  '/baseRev',
  NOT_PATCHABLE,
  'This view cannot be patched. Publish a complete view instead.',
);

const isTemplate = (origin: SurfaceOrigin | null): boolean =>
  origin === 'template_model_off' || origin === 'template_view_failed';

const clipIssues = (
  issues: readonly { path: string; code: string; message: string }[],
): SurfaceIssue[] =>
  issues.slice(0, MAX_SURFACE_ISSUES).map((entry) => ({
    path: entry.path.slice(0, 200),
    code: entry.code.slice(0, 64),
    message: entry.message.slice(0, 300),
  }));

const serialize = (value: unknown): string | undefined => JSON.stringify(value);

function sizeIssue(input: unknown): SurfaceToolResult | undefined {
  try {
    const serialized = serialize(input);
    if (serialized === undefined) return issue('', 'not_json', 'Input is not JSON');
    if (Buffer.byteLength(serialized) > MAX_SURFACE_BYTES) {
      return issue('', 'too_large', `Input is larger than ${String(MAX_SURFACE_BYTES)} bytes`);
    }
  } catch {
    return issue('', 'not_json', 'Input is not JSON');
  }
  return undefined;
}

export function createSurfacesService(
  db: Database,
  {
    datasets,
    events,
    sessions,
  }: {
    datasets: Pick<DatasetsService, 'findOrderRow'>;
    events: Pick<EventsService, 'appendServerEvent' | 'currentSurfaceOrigin'>;
    sessions: Pick<SessionsService, 'inLockedTransaction'>;
  },
) {
  const repository = createSurfacesRepository();
  /** A caller that hands in its transaction already holds the session lock. */
  const underSessionLock = <T>(
    context: SurfaceWriteContext,
    tx: Transaction | undefined,
    work: (tx: Transaction) => Promise<T>,
  ) =>
    tx ? work(tx) : sessions.inLockedTransaction(context.organizationId, context.sessionId, work);

  /** Every reference to an order, looked up in the session that the view belongs to. */
  const orderIssues = (context: SurfaceWriteContext, surface: Surface, tx: Transaction) =>
    checkOrderReferences(surface, (datasetId) =>
      datasets.findOrderRow(context.organizationId, context.sessionId, datasetId, tx),
    );

  return {
    /** `origin` comes from the caller in the server, never from the input. */
    async publishSurface(
      context: SurfaceWriteContext,
      input: unknown,
      origin: SurfaceOrigin,
      tx?: Transaction,
    ): Promise<SurfaceToolResult> {
      const tooLarge = sizeIssue(input);
      if (tooLarge) return tooLarge;
      const validated = catalog.validateSurface(input);
      if (!validated.ok) return { ok: false, issues: clipIssues(validated.issues) };

      return underSessionLock(context, tx, async (executor): Promise<SurfaceToolResult> => {
        const issues = await orderIssues(context, validated.value, executor);
        if (issues.length > 0) return { ok: false, issues: clipIssues(issues) };
        const row = await repository.upsertNext(executor, context.organizationId, {
          sessionId: context.sessionId,
          catalogVersion: validated.value.catalogVersion,
          document: validated.value,
        });
        if (!row) throw notFound('Session');
        await events.appendServerEvent(executor, {
          organizationId: context.organizationId,
          sessionId: context.sessionId,
          ...(context.runId === undefined ? {} : { runId: context.runId }),
          type: 'surface.snapshot',
          payload: { rev: row.rev, surface: row.document, origin },
        });
        return { ok: true, rev: row.rev };
      });
    },

    async patchSurface(
      context: SurfaceWriteContext,
      input: unknown,
      tx?: Transaction,
    ): Promise<SurfaceToolResult> {
      const tooLarge = sizeIssue(input);
      if (tooLarge) return tooLarge;
      const validatedPatch = catalog.validatePatch(input);
      if (!validatedPatch.ok) return { ok: false, issues: clipIssues(validatedPatch.issues) };

      return underSessionLock(context, tx, async (executor): Promise<SurfaceToolResult> => {
        const row = await repository.findForUpdate(
          executor,
          context.organizationId,
          context.sessionId,
        );
        if (!row) return issue('', 'no_surface', 'No surface has been published yet');
        const origin = await events.currentSurfaceOrigin(
          executor,
          context.organizationId,
          context.sessionId,
        );
        if (isTemplate(origin)) return NOT_PATCHABLE_RESULT;

        let applied: Surface;
        try {
          applied = applyPatch(row.document, validatedPatch.value);
        } catch (error) {
          if (error instanceof RevMismatchError) {
            return issue(
              '/baseRev',
              'rev_mismatch',
              `The surface is at rev ${String(error.expected)} but the patch is based on rev ${String(error.got)}`,
            );
          }
          if (error instanceof PatchError) return issue('', 'patch_failed', error.message);
          throw error;
        }

        const checked = catalog.validateSurface(applied);
        if (!checked.ok) return { ok: false, issues: clipIssues(checked.issues) };
        const issues = await orderIssues(context, checked.value, executor);
        if (issues.length > 0) return { ok: false, issues: clipIssues(issues) };

        await repository.replace(executor, context.organizationId, context.sessionId, {
          rev: checked.value.rev,
          catalogVersion: checked.value.catalogVersion,
          document: checked.value,
        });
        await events.appendServerEvent(executor, {
          organizationId: context.organizationId,
          sessionId: context.sessionId,
          ...(context.runId === undefined ? {} : { runId: context.runId }),
          type: 'surface.patch',
          payload: { rev: checked.value.rev, patch: validatedPatch.value },
        });
        return { ok: true, rev: checked.value.rev };
      });
    },

    async getCurrent(
      organizationId: string,
      sessionId: string,
      executor: Executor = db,
    ): Promise<Surface | null> {
      const row = await repository.find(executor, organizationId, sessionId);
      return row?.document ?? null;
    },
  };
}

export type SurfacesService = ReturnType<typeof createSurfacesService>;
