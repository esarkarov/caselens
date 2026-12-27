import { catalog } from '@caselens/catalog';
import { SCHEMA_VERSION, type JsonObject } from '@caselens/contracts';
import { eq, events, surfaces } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createSurfacesService, MAX_SURFACE_BYTES } from '../features/surfaces';
import { createAgentBed, expectGapFree, type AgentBed } from './agent-support';

const element = (id: string, type: string, props: JsonObject = {}, children?: string[]) => ({
  id,
  type,
  props,
  ...(children ? { children } : {}),
});

const surfaceWith = (extra: Record<string, JsonObject> = {}, rootChildren = ['title']) => ({
  schemaVersion: SCHEMA_VERSION,
  catalogVersion: catalog.version,
  surfaceId: 'case-view',
  rev: 41,
  root: 'root',
  elements: {
    root: element('root', 'Stack', {}, [...rootChildren, ...Object.keys(extra)]),
    title: element('title', 'Heading', { text: 'Case HG-1001' }),
    ...extra,
  },
  state: {},
});

describe('surfaces service', () => {
  let bed: AgentBed;
  let services: ReturnType<AgentBed['runtime']>;

  const fresh = async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    return { organizationId: bed.tenant.organizationId, sessionId };
  };
  const stored = async (sessionId: string) => {
    const [row] = await bed.harness.database.db
      .select()
      .from(surfaces)
      .where(eq(surfaces.sessionId, sessionId));
    return row;
  };
  const eventsOfType = async (sessionId: string, type: string) =>
    (await bed.eventsOf(sessionId)).filter((event) => event.type === type);

  beforeAll(async () => {
    bed = await createAgentBed();
    services = bed.runtime({
      model: 'x',
      createSession: () => ({ runPhase: () => Promise.reject(new Error('unused')) }),
    });
  });

  afterAll(async () => {
    await bed.close();
  });

  describe('publishSurface', () => {
    it('stores the parsed surface and writes the snapshot event in the same transaction', async () => {
      const context = await fresh();

      const result = await services.surfaces.publishSurface(context, surfaceWith(), 'agent');

      expect(result).toEqual({ ok: true, rev: 0 });
      const row = await stored(context.sessionId);
      expect(row?.rev).toBe(0);
      expect(row?.document.rev).toBe(0);
      expect(row?.document.elements.root?.props).toMatchObject({ direction: 'column', gap: 'md' });
      const [snapshot] = await eventsOfType(context.sessionId, 'surface.snapshot');
      expect(snapshot?.payload).toMatchObject({ rev: 0, surface: { surfaceId: 'case-view' } });
    });

    it('assigns the next revision itself and ignores the one the model sent', async () => {
      const context = await fresh();

      await services.surfaces.publishSurface(context, surfaceWith(), 'agent');
      const second = await services.surfaces.publishSurface(
        context,
        { ...surfaceWith(), rev: 99 },
        'agent',
      );

      expect(second).toEqual({ ok: true, rev: 1 });
      expect((await stored(context.sessionId))?.document.rev).toBe(1);
      const snapshots = await eventsOfType(context.sessionId, 'surface.snapshot');
      expect(snapshots.map((event) => event.payload.rev)).toEqual([0, 1]);
      expectGapFree(await bed.eventsOf(context.sessionId));
    });

    it('rejects unknown keys and unknown components with structured issues and stores nothing', async () => {
      const context = await fresh();
      const withExtraKey = { ...surfaceWith(), onClick: 'alert(1)' };
      const withUnknownProp = surfaceWith({ x: element('x', 'Text', { text: 'a', onClick: 'x' }) });
      const withUnknownType = surfaceWith({ y: element('y', 'Script', { text: 'a' }) });

      for (const input of [withExtraKey, withUnknownProp, withUnknownType]) {
        const result = await services.surfaces.publishSurface(context, input, 'agent');
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.issues.length).toBeGreaterThan(0);
          expect(result.issues.length).toBeLessThanOrEqual(20);
        }
      }
      expect(await stored(context.sessionId)).toBeUndefined();
      expect(await eventsOfType(context.sessionId, 'surface.snapshot')).toHaveLength(0);
    });

    it('rejects a publish that violates the element limit', async () => {
      const context = await fresh();
      const extras = Object.fromEntries(
        Array.from({ length: 300 }, (_v, index) => [
          `t${String(index)}`,
          element(`t${String(index)}`, 'Text', { text: 'x' }),
        ]),
      );

      const result = await services.surfaces.publishSurface(context, surfaceWith(extras), 'agent');

      expect(result).toMatchObject({ ok: false, issues: [{ code: 'too_many_elements' }] });
      expect(await stored(context.sessionId)).toBeUndefined();
    });

    it('rejects a publish larger than the byte limit', async () => {
      const context = await fresh();
      const huge = { ...surfaceWith(), padding: 'x'.repeat(MAX_SURFACE_BYTES) };

      const result = await services.surfaces.publishSurface(context, huge, 'agent');

      expect(result).toMatchObject({ ok: false, issues: [{ code: 'too_large' }] });
    });

    it('leaves no row and no event when the event write fails', async () => {
      const context = await fresh();
      const failing = createSurfacesService(bed.harness.database.db, {
        datasets: services.datasets,
        events: {
          appendServerEvent: () => Promise.reject(new Error('event store down')),
          currentSurfaceOrigin: (...args) => services.events.currentSurfaceOrigin(...args),
        },
        sessions: services.sessions,
      });

      await expect(failing.publishSurface(context, surfaceWith(), 'agent')).rejects.toThrow(
        'event store down',
      );

      expect(await stored(context.sessionId)).toBeUndefined();
      expect(await bed.eventsOf(context.sessionId)).toHaveLength(0);
    });
  });

  describe('patchSurface', () => {
    const patch = (baseRev: number, ops: unknown[]) => ({ surfaceId: 'case-view', baseRev, ops });
    const upsertText = (id: string, text: string) => ({
      op: 'upsert',
      element: element(id, 'Text', { text }),
    });
    const attach = (id: string, text: string) => [
      upsertText(id, text),
      { op: 'upsert', element: element('root', 'Stack', {}, ['title', id]) },
    ];

    it('applies a valid patch, bumps the revision and writes the patch event', async () => {
      const context = await fresh();
      await services.surfaces.publishSurface(context, surfaceWith(), 'agent');

      const result = await services.surfaces.patchSurface(
        context,
        patch(0, [
          ...attach('note', 'Added by patch'),
          { op: 'setState', path: '/seen', value: true },
        ]),
      );

      expect(result).toEqual({ ok: true, rev: 1 });
      const row = await stored(context.sessionId);
      expect(row?.rev).toBe(1);
      expect(row?.document.rev).toBe(1);
      expect(row?.document.elements.note).toBeDefined();
      expect(row?.document.state).toEqual({ seen: true });
      const [event] = await eventsOfType(context.sessionId, 'surface.patch');
      expect(event?.payload).toMatchObject({ rev: 1, patch: { baseRev: 0 } });
    });

    it('reports a revision mismatch as a structured issue and changes nothing', async () => {
      const context = await fresh();
      await services.surfaces.publishSurface(context, surfaceWith(), 'agent');

      const result = await services.surfaces.patchSurface(
        context,
        patch(7, [upsertText('n', 'x')]),
      );

      expect(result).toMatchObject({
        ok: false,
        issues: [{ path: '/baseRev', code: 'rev_mismatch' }],
      });
      expect((await stored(context.sessionId))?.rev).toBe(0);
      expect(await eventsOfType(context.sessionId, 'surface.patch')).toHaveLength(0);
    });

    it('rejects a patch whose result would be an invalid surface', async () => {
      const context = await fresh();
      await services.surfaces.publishSurface(context, surfaceWith(), 'agent');

      const orphan = await services.surfaces.patchSurface(
        context,
        patch(0, [upsertText('lonely', 'not attached to the root')]),
      );
      const missingRoot = await services.surfaces.patchSurface(
        context,
        patch(0, [{ op: 'remove', id: 'title' }]),
      );

      expect(orphan.ok).toBe(false);
      expect(missingRoot.ok).toBe(false);
      expect((await stored(context.sessionId))?.rev).toBe(0);
    });

    it('rejects unknown keys and oversized patches', async () => {
      const context = await fresh();
      await services.surfaces.publishSurface(context, surfaceWith(), 'agent');

      const unknownKey = await services.surfaces.patchSurface(context, {
        ...patch(0, [upsertText('n', 'x')]),
        extra: true,
      });
      const tooManyOps = await services.surfaces.patchSurface(
        context,
        patch(
          0,
          Array.from({ length: 101 }, (_v, index) => upsertText(`n${String(index)}`, 'x')),
        ),
      );

      expect(unknownKey.ok).toBe(false);
      expect(tooManyOps.ok).toBe(false);
      expect((await stored(context.sessionId))?.rev).toBe(0);
    });

    it('answers no_surface when nothing has been published', async () => {
      const context = await fresh();

      const result = await services.surfaces.patchSurface(
        context,
        patch(0, [upsertText('n', 'x')]),
      );

      expect(result).toMatchObject({ ok: false, issues: [{ code: 'no_surface' }] });
    });

    it('leaves the stored surface and the event log unchanged when the event write fails', async () => {
      const context = await fresh();
      await services.surfaces.publishSurface(context, surfaceWith(), 'agent');
      const before = await stored(context.sessionId);
      const eventCount = (await bed.eventsOf(context.sessionId)).length;
      const failing = createSurfacesService(bed.harness.database.db, {
        datasets: services.datasets,
        events: {
          appendServerEvent: () => Promise.reject(new Error('event store down')),
          currentSurfaceOrigin: (...args) => services.events.currentSurfaceOrigin(...args),
        },
        sessions: services.sessions,
      });

      await expect(failing.patchSurface(context, patch(0, attach('note', 'x')))).rejects.toThrow(
        'event store down',
      );

      expect(await stored(context.sessionId)).toEqual(before);
      expect(await bed.eventsOf(context.sessionId)).toHaveLength(eventCount);
    });

    it('serialises concurrent patches so exactly one wins per revision', async () => {
      const context = await fresh();
      await services.surfaces.publishSurface(context, surfaceWith(), 'agent');

      const results = await Promise.all(
        Array.from({ length: 6 }, (_v, index) =>
          services.surfaces.patchSurface(context, patch(0, attach(`c${String(index)}`, 'x'))),
        ),
      );

      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect((await stored(context.sessionId))?.rev).toBe(1);
      expect(await eventsOfType(context.sessionId, 'surface.patch')).toHaveLength(1);
      expectGapFree(await bed.eventsOf(context.sessionId));
    });
  });

  it('keeps the events table free of surface rows from failed writes', async () => {
    const context = await fresh();
    await services.surfaces.publishSurface(context, { nope: true }, 'agent');
    const rows = await bed.harness.database.db
      .select()
      .from(events)
      .where(eq(events.sessionId, context.sessionId));
    expect(rows).toHaveLength(0);
  });
});
