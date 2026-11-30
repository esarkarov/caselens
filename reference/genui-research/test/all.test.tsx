import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToString } from 'react-dom/server';
import { catalog, COMPONENTS } from '../src/catalog';
import { LIMITS, checkGraph, getElement, ElementId, type Surface } from '../src/ui-schema';
import { applyPatch, RevMismatch } from '../src/reducer';
import { createClientSession } from '../src/events';
import type { ServerEvent } from '../src/events';
import { decideAction, issueRefund, type ActionRegistry } from '../src/actions';
import { createSurfaceStore, register, SurfaceRenderer, safeHref, type NodeProps } from '../src/renderer';

const base = (elements: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  schemaVersion: 1, catalogVersion: '2026.11', surfaceId: 's1', rev: 0, root: 'root', elements, ...extra,
});
const ok = base({
  root: { type: 'Stack', children: ['t1', 'ap'] },
  t1: { type: 'Text', props: { text: '<img src=x onerror=alert(1)>' } },
  ap: { type: 'ApprovalCard', props: { title: 'Refund', rationale: 'Late', action: { actionId: 'issueRefund', args: { orderId: 'ord_abc123', amountCents: 4200 } } } },
});

test('valid surface passes and defaults are applied', () => {
  const r = catalog.validateSurface(ok);
  assert.ok(r.ok);
  if (r.ok) assert.equal((r.surface.elements.t1!.props as { tone: string }).tone, 'default');
});

test('unknown component, extra props and bad props are rejected', () => {
  const bad = (el: unknown) => catalog.validateSurface(base({ root: el }));
  assert.ok(!bad({ type: 'Script', props: {} }).ok);
  assert.ok(!bad({ type: 'Text', props: { text: 'x', onClick: 'alert(1)' } }).ok); // strict
  assert.ok(!bad({ type: 'Text', props: { text: 'x'.repeat(2001) } }).ok);
  assert.ok(!bad({ type: 'Text', props: { text: 'x' }, children: ['nope'] }).ok); // Text takes no children
});

test('graph rules: depth, cycle, orphan, shared child, too many', () => {
  const chain = (n: number) => {
    const els: Record<string, unknown> = {};
    for (let i = 0; i < n; i++) els[i === 0 ? 'root' : `n${i}`] = { type: 'Stack', children: i + 1 < n ? [`n${i + 1}`] : [] };
    return base(els);
  };
  assert.ok(catalog.validateSurface(chain(LIMITS.maxDepth + 1)).ok); // depth 8 is allowed
  const deep = catalog.validateSurface(chain(LIMITS.maxDepth + 2));
  assert.ok(!deep.ok && deep.issues.some((i) => i.code === 'too_deep'));

  const cyc = catalog.validateSurface(base({ root: { type: 'Stack', children: ['a'] }, a: { type: 'Stack', children: ['root'] } }));
  assert.ok(!cyc.ok && cyc.issues.some((i) => i.code === 'cycle'));

  const orphan = catalog.validateSurface(base({ root: { type: 'Stack' }, lost: { type: 'Stack' } }));
  assert.ok(!orphan.ok && orphan.issues.some((i) => i.code === 'orphan'));

  const shared = catalog.validateSurface(base({ root: { type: 'Stack', children: ['a', 'b'] }, a: { type: 'Stack', children: ['c'] }, b: { type: 'Stack', children: ['c'] }, c: { type: 'Stack' } }));
  assert.ok(!shared.ok && shared.issues.some((i) => i.code === 'multiple_parents'));

  const many: Record<string, unknown> = { root: { type: 'Stack', children: [] } };
  for (let i = 0; i < LIMITS.maxElements + 1; i++) many[`e${i}`] = { type: 'Stack' };
  const m = catalog.validateSurface(base(many));
  assert.ok(!m.ok && m.issues.some((i) => i.code === 'too_many_elements'));
});

test('streaming: a missing child is tolerated only when asked', () => {
  const partial = base({ root: { type: 'Stack', children: ['later'] } });
  assert.ok(!catalog.validateSurface(partial).ok);
  assert.ok(catalog.validateSurface(partial, { allowMissingChildren: true }).ok);
});

test('inherited property names cannot masquerade as elements', () => {
  assert.ok(!ElementId.safeParse('constructor').success);
  const r = catalog.validateSurface(base({ root: { type: 'Stack', children: ['constructor'] } }));
  assert.ok(!r.ok);
  const s = base({ root: { type: 'Stack' } }) as unknown as Surface;
  assert.equal(getElement(s, 'constructor'), undefined);
});

test('patches: rev check, structure sharing, prototype pollution blocked', () => {
  const v = catalog.validateSurface(ok);
  assert.ok(v.ok);
  if (!v.ok) return;
  const s0 = v.surface;
  const s1 = applyPatch(s0, { surfaceId: 's1', baseRev: 0, ops: [{ op: 'upsert', id: 't1', element: { type: 'Text', v: 1, props: { text: 'hi', tone: 'muted' } } }] });
  assert.equal(s1.rev, 1);
  assert.equal(s1.elements.ap, s0.elements.ap); // untouched element keeps identity
  assert.notEqual(s1.elements.t1, s0.elements.t1);
  assert.throws(() => applyPatch(s1, { surfaceId: 's1', baseRev: 0, ops: [{ op: 'remove', id: 't1' }] }), RevMismatch);
  assert.throws(() => applyPatch(s1, { surfaceId: 's1', baseRev: 1, ops: [{ op: 'setState', path: '/__proto__/polluted', value: 'yes' }] }));
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  const s2 = applyPatch(s1, { surfaceId: 's1', baseRev: 1, ops: [{ op: 'setState', path: '/filters/status', value: 'open' }] });
  assert.deepEqual(s2.state, { filters: { status: 'open' } });
});

test('model-facing catalog is generated JSON Schema, strict', () => {
  const d = catalog.describeForModel();
  assert.equal(d.length, COMPONENTS.length);
  const table = d.find((x) => x.type === 'DataTable')!;
  assert.equal((table.propsSchema as { additionalProperties?: boolean }).additionalProperties, false);
});

const registry = { issueRefund } as unknown as ActionRegistry;
const surface = (() => { const v = catalog.validateSurface(ok); if (!v.ok) throw new Error('fixture'); return v.surface; })();
const offered = { orderId: 'ord_abc123', amountCents: 4200 };
const call = (role: 'tier1' | 'tier2' | 'manager', args: unknown, elementId = 'ap') =>
  decideAction({ surface, elementId, requestedArgs: args, principal: { userId: 'u1', role }, idempotencyKey: 'k1', registry });

test('actions: only what the stored surface offers can run', () => {
  assert.equal(call('tier1', offered).kind, 'execute');
  assert.deepEqual(call('tier1', { ...offered, amountCents: 4300 }), { kind: 'deny', reason: 'not_offered' }); // forged
  assert.deepEqual(call('tier1', offered, 't1'), { kind: 'deny', reason: 'element_missing' });
  assert.deepEqual(call('tier1', offered, 'constructor'), { kind: 'deny', reason: 'element_missing' });
});

test('actions: a valid, offered refund above the role limit is not executed', () => {
  const big = { orderId: 'ord_abc123', amountCents: 20_000 };
  const s = structuredClone(surface);
  (s.elements.ap!.props as { action: { args: unknown } }).action.args = big;
  const d = decideAction({ surface: s, elementId: 'ap', requestedArgs: big, principal: { userId: 'u1', role: 'tier1' }, idempotencyKey: 'k', registry });
  assert.equal(d.kind, 'needs_higher_approval');
  if (d.kind === 'needs_higher_approval') assert.equal(d.requiredRole, 'tier2');
  const d2 = decideAction({ surface: s, elementId: 'ap', requestedArgs: big, principal: { userId: 'u2', role: 'tier2' }, idempotencyKey: 'k', registry });
  assert.equal(d2.kind, 'execute');
});

const ev = (seq: number, type: ServerEvent['type'] = 'run.phase') =>
  ({ seq, sessionId: 'x', ts: 't', type, payload: { phase: 'triage', label: 'l' } }) as ServerEvent;

test('sequencer: duplicates dropped, gap requests a snapshot, rev mismatch resyncs', () => {
  const store = createSurfaceStore();
  let snapshots = 0;
  const session = createClientSession(store, () => { snapshots++; });
  const snap = { seq: 1, sessionId: 'x', ts: 't', type: 'surface.snapshot', payload: { surface } } as ServerEvent;
  assert.equal(session.push(snap), 'applied');
  assert.equal(session.push(snap), 'duplicate');
  assert.equal(session.push(ev(3)), 'gap');
  assert.equal(snapshots, 1);
  const stale = { seq: 2, sessionId: 'x', ts: 't', type: 'surface.patch', payload: { patch: { surfaceId: 's1', baseRev: 9, ops: [{ op: 'remove', id: 't1' }] } } } as ServerEvent;
  assert.equal(session.push(stale), 'applied');
  assert.equal(snapshots, 2); // mismatch asked for a fresh snapshot
  assert.equal(store.get()?.rev, 0);
});

test('safeHref allows relative and allowlisted https only', () => {
  const hosts = new Set(['help.example.test']);
  assert.equal(safeHref('/cases/1', hosts), '/cases/1');
  assert.equal(safeHref('//evil.test', hosts), null);
  assert.equal(safeHref('javascript:alert(1)', hosts), null);
  assert.equal(safeHref('https://evil.test/x', hosts), null);
  assert.ok(safeHref('https://help.example.test/x', hosts));
});

test('renderer: text is escaped, unknown components fall back, undeclared events never dispatch', () => {
  const [text, stack, card] = COMPONENTS.filter((c) => ['Text', 'Stack', 'ApprovalCard'].includes(c.type));
  const dispatched: unknown[] = [];
  const Text = ({ props }: NodeProps<{ text: string }>) => <p>{props.text}</p>;
  const Stack = ({ children }: NodeProps) => <div>{children}</div>;
  const Card = ({ props, emit }: NodeProps<{ title: string }>) => { emit('approve'); emit('constructor'); emit('unknown'); return <section>{props.title}</section>; };
  const registry = new Map([register(text as typeof COMPONENTS[0], Text as never), register(stack as typeof COMPONENTS[1], Stack as never), register(card as typeof COMPONENTS[3], Card as never)]);
  const store = createSurfaceStore({ ...surface, elements: { ...surface.elements, ghost: { type: 'Script', v: 1, props: {} } , root: { ...surface.elements.root!, children: ['t1', 'ap', 'ghost'] } } });
  const html = renderToString(<SurfaceRenderer store={store} registry={registry} dispatch={(i) => dispatched.push(i)} />);
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('data-fallback="unknown_component"'));
  assert.equal(dispatched.length, 1); // only the declared 'approve' event, routed as 'action'
  assert.equal((dispatched[0] as { route: string }).route, 'action');
});
