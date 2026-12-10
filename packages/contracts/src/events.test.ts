import { describe, expect, it } from 'vitest';

import {
  EVENT_PAYLOADS,
  PHASE_TOOLS,
  READ_PREVIEW_MAX_ROWS,
  ReadToolResult,
  RunBudgets,
  RunId,
  ServerEvent,
  SurfaceToolResult,
  newId,
} from './index';

const runId = newId('run');
const datasetId = newId('dataset');
const actionRecordId = newId('actionRecord');
const approvalId = newId('approval');

describe('run ids', () => {
  it('uses the run_ prefix and rejects other prefixes', () => {
    expect(runId).toMatch(/^run_[0-9a-f]{32}$/);
    expect(RunId.safeParse(runId).success).toBe(true);
    expect(RunId.safeParse(datasetId).success).toBe(false);
  });
});

describe('ServerEvent', () => {
  it('accepts every payload shape from the Phase 4 brief', () => {
    const samples = [
      { type: 'run.started', payload: { runId } },
      { type: 'run.phase', payload: { runId, phase: 'gathering', label: 'Gathering case facts' } },
      { type: 'text.delta', payload: { runId, text: 'Hello' } },
      { type: 'tool.started', payload: { runId, toolCallId: 'c1', tool: 'getOrder' } },
      {
        type: 'tool.finished',
        payload: {
          runId,
          toolCallId: 'c1',
          tool: 'getOrder',
          ok: true,
          datasetId,
          rowCount: 1,
          summary: 'Loaded 1 row',
        },
      },
      { type: 'run.finished', payload: { runId, status: 'awaiting_user' } },
      { type: 'run.error', payload: { runId, code: 'surface_invalid', message: 'Gave up' } },
      { type: 'run.cancelled', payload: { runId } },
      {
        type: 'action.result',
        payload: {
          actionRecordId,
          elementId: 'refund',
          actionId: 'issueRefund',
          status: 'executed',
        },
      },
      {
        type: 'approval.updated',
        payload: { approvalId, actionRecordId, status: 'approved' },
      },
    ];
    for (const sample of samples) {
      expect(ServerEvent.safeParse(sample).success, sample.type).toBe(true);
    }
  });

  it('rejects unknown types, unknown keys and unstable error codes', () => {
    expect(ServerEvent.safeParse({ type: 'approval.requested', payload: {} }).success).toBe(false);
    expect(
      ServerEvent.safeParse({ type: 'run.started', payload: { runId, extra: 1 } }).success,
    ).toBe(false);
    expect(
      ServerEvent.safeParse({ type: 'run.error', payload: { runId, code: 'oops', message: 'x' } })
        .success,
    ).toBe(false);
  });

  it('carries no free text and no unknown status in an action result', () => {
    const payload = {
      actionRecordId,
      elementId: 'refund',
      actionId: 'issueRefund',
      status: 'executed',
    };
    expect(ServerEvent.safeParse({ type: 'action.result', payload }).success).toBe(true);
    for (const changed of [
      { ...payload, message: 'Refunded' },
      { ...payload, status: 'done' },
      { ...payload, actionRecordId: runId },
      { ...payload, actionId: 'deleteCustomer' },
    ]) {
      expect(ServerEvent.safeParse({ type: 'action.result', payload: changed }).success).toBe(
        false,
      );
    }
  });

  it('carries no free text and no unknown status in an approval update', () => {
    const payload = { approvalId, actionRecordId, status: 'expired' };
    expect(ServerEvent.safeParse({ type: 'approval.updated', payload }).success).toBe(true);
    for (const changed of [
      { ...payload, reason: 'Too late' },
      { ...payload, status: 'pending_approval' },
      { ...payload, approvalId: actionRecordId },
      { ...payload, decidedBy: 'user_1' },
    ]) {
      expect(ServerEvent.safeParse({ type: 'approval.updated', payload: changed }).success).toBe(
        false,
      );
    }
  });

  it('has one payload schema per event type', () => {
    expect(Object.keys(EVENT_PAYLOADS).sort()).toEqual(
      [
        'action.result',
        'approval.updated',
        'run.cancelled',
        'run.error',
        'run.finished',
        'run.phase',
        'run.started',
        'surface.patch',
        'surface.snapshot',
        'text.delta',
        'tool.finished',
        'tool.started',
      ].sort(),
    );
  });
});

describe('read tool results and budgets', () => {
  it('caps the preview rows', () => {
    const base = { datasetId, rowCount: 100, columns: [{ key: 'a', label: 'A' }] };
    const rows = (n: number) => Array.from({ length: n }, (_v, index) => ({ a: index }));
    expect(
      ReadToolResult.safeParse({ ...base, preview: rows(READ_PREVIEW_MAX_ROWS) }).success,
    ).toBe(true);
    expect(
      ReadToolResult.safeParse({ ...base, preview: rows(READ_PREVIEW_MAX_ROWS + 1) }).success,
    ).toBe(false);
  });

  it('limits surface issues to twenty', () => {
    const issue = { path: '/x', code: 'bad', message: 'bad' };
    expect(
      SurfaceToolResult.safeParse({ ok: false, issues: Array.from({ length: 20 }, () => issue) })
        .success,
    ).toBe(true);
    expect(
      SurfaceToolResult.safeParse({ ok: false, issues: Array.from({ length: 21 }, () => issue) })
        .success,
    ).toBe(false);
  });

  it('allows only read tools while gathering and only UI tools while composing', () => {
    expect(PHASE_TOOLS.gathering).not.toContain('publishSurface');
    expect(PHASE_TOOLS.composing).toEqual(['publishSurface', 'patchSurface']);
    expect(PHASE_TOOLS.analyzing).toEqual([]);
  });

  it('parses run budgets strictly', () => {
    const budgets = {
      maxSteps: 12,
      maxToolCalls: 20,
      maxOutputTokens: 8000,
      timeoutMs: 120000,
      repairAttempts: 2,
    };
    expect(RunBudgets.safeParse(budgets).success).toBe(true);
    expect(RunBudgets.safeParse({ ...budgets, extra: 1 }).success).toBe(false);
  });
});
