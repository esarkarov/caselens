import { SurfaceOrigin, type JsonObject, type RunErrorCode } from '@caselens/contracts';
import type { Executor } from '@caselens/db';

import { MODEL_CALLS_OFF } from '../../platform/config';
import { selectLatestSnapshot, selectRunFacts, type StoredEvent } from './repository';

export interface RunFacts {
  readonly model: string;
  readonly errorCode: RunErrorCode | null;
  /** The last `surface.snapshot` the run wrote. */
  readonly lastSnapshotSeq: number | null;
}

/**
 * Who made a view whose snapshot was stored before the origin was: the one rule for the stream,
 * the log, the session snapshot and the patch check. What cannot be proved is `unknown`.
 */
export function deriveSurfaceOrigin(seq: number, run: RunFacts | null): SurfaceOrigin {
  if (run === null) return 'unknown';
  if (run.model === MODEL_CALLS_OFF) return 'template_model_off';
  if (run.errorCode === 'surface_invalid' && run.lastSnapshotSeq === seq) {
    return 'template_view_failed';
  }
  return 'agent';
}

const lacksOrigin = (row: Pick<StoredEvent, 'type' | 'payload'>): boolean =>
  row.type === 'surface.snapshot' && !Object.hasOwn(row.payload, 'origin');

/** Fills in the origin of every snapshot stored without one. A stored origin is kept as it is. */
export async function withSurfaceOrigins<
  T extends Pick<StoredEvent, 'seq' | 'runId' | 'type' | 'payload'>,
>(executor: Executor, organizationId: string, rows: readonly T[]): Promise<T[]> {
  const missing = rows.filter(lacksOrigin);
  if (missing.length === 0) return [...rows];
  const runIds = [...new Set(missing.flatMap((row) => (row.runId === null ? [] : [row.runId])))];
  const facts = new Map(
    (runIds.length === 0 ? [] : await selectRunFacts(executor, organizationId, runIds)).map(
      ({ id, ...run }) => [id, run],
    ),
  );
  return rows.map((row) => {
    if (!lacksOrigin(row)) return row;
    const run = row.runId === null ? null : (facts.get(row.runId) ?? null);
    const payload: JsonObject = { ...row.payload, origin: deriveSurfaceOrigin(row.seq, run) };
    return { ...row, payload };
  });
}

/** The origin of the view stored now, or `null` when no snapshot was ever written. */
export async function currentSurfaceOrigin(
  executor: Executor,
  organizationId: string,
  sessionId: string,
): Promise<SurfaceOrigin | null> {
  const latest = await selectLatestSnapshot(executor, organizationId, sessionId);
  if (!latest) return null;
  const [row] = await withSurfaceOrigins(executor, organizationId, [latest]);
  const origin = SurfaceOrigin.safeParse(row?.payload.origin);
  return origin.success ? origin.data : 'unknown';
}
