import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  LogEntry,
  SCHEMA_VERSION,
  SequencedEvent,
  ServerEvent,
  SessionSnapshot,
  SurfaceOrigin,
  SurfaceSnapshotPayload,
  newId,
} from './index';

const surface = {
  schemaVersion: SCHEMA_VERSION,
  catalogVersion: '2026.01',
  surfaceId: 'case-view',
  rev: 0,
  root: 'root',
  elements: { root: { id: 'root', type: 'Heading', props: { text: 'Case' } } },
  state: {},
};

const snapshotEvent = (origin?: unknown) => ({
  type: 'surface.snapshot',
  payload: { rev: 0, surface, ...(origin === undefined ? {} : { origin }) },
});

const session = {
  seq: 3,
  session: { id: newId('session'), caseId: newId('case'), status: 'active', lastSeq: 3 },
  surface,
  messages: [],
  run: null,
  activity: [],
};

describe('SurfaceOrigin', () => {
  it('names who made the view, and an unknown author', () => {
    expect(SurfaceOrigin.options).toEqual([
      'agent',
      'template_model_off',
      'template_view_failed',
      'unknown',
    ]);
  });
});

describe('the origin of a surface snapshot', () => {
  it('keeps every origin in the payload, the event, a sequenced event and a log entry', () => {
    for (const origin of SurfaceOrigin.options) {
      const event = snapshotEvent(origin);
      expect(ServerEvent.parse(event)).toMatchObject({ payload: { origin } });
      expect(SequencedEvent.parse({ seq: 1, event }).event).toMatchObject({ payload: { origin } });
      expect(
        LogEntry.parse({ seq: 1, event, createdAt: '2026-12-24T10:00:00.000Z' }).event,
      ).toMatchObject({ payload: { origin } });
    }
  });

  it('reads an event stored before the origin existed, without inventing one', () => {
    const parsed = ServerEvent.parse(snapshotEvent());
    expect(parsed.type === 'surface.snapshot' && 'origin' in parsed.payload).toBe(false);
  });

  it('stays strict: an unknown origin or another new key is refused', () => {
    expect(ServerEvent.safeParse(snapshotEvent('server')).success).toBe(false);
    expect(ServerEvent.safeParse(snapshotEvent(null)).success).toBe(false);
    expect(
      SurfaceSnapshotPayload.safeParse({ rev: 0, surface, origin: 'agent', author: 'x' }).success,
    ).toBe(false);
  });

  it('is refused by the payload schema as it was before, so a tab built before it resyncs', () => {
    const before = SurfaceSnapshotPayload.omit({ origin: true });
    expect(before.safeParse({ rev: 0, surface }).success).toBe(true);
    expect(before.safeParse({ rev: 0, surface, origin: 'agent' }).success).toBe(false);
  });
});

describe('the origin in a session snapshot', () => {
  it('keeps each origin, and null when there is no view', () => {
    for (const origin of SurfaceOrigin.options) {
      expect(SessionSnapshot.parse({ ...session, surfaceOrigin: origin }).surfaceOrigin).toBe(
        origin,
      );
    }
    expect(
      SessionSnapshot.parse({ ...session, surface: null, surfaceOrigin: null }).surfaceOrigin,
    ).toBeNull();
  });

  it('leaves it absent for an API built before it, and refuses an unknown value', () => {
    expect('surfaceOrigin' in SessionSnapshot.parse(session)).toBe(false);
    expect(SessionSnapshot.safeParse({ ...session, surfaceOrigin: 'server' }).success).toBe(false);
  });

  it('is dropped by the snapshot schema as it was before', () => {
    const before = z.object(SessionSnapshot.omit({ surfaceOrigin: true }).shape);
    const parsed = before.parse({ ...session, surfaceOrigin: 'agent' });
    expect('surfaceOrigin' in parsed).toBe(false);
  });
});
