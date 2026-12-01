'use client';

import { eventRoute, getElement, readPointer } from '@caselens/catalog';
import { Interaction, LIMITS, type JsonValue } from '@caselens/contracts';
import { Component, memo, useCallback, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import { catalogRegistry } from './catalog-registry';
import { RendererContext, useRendererContext, type RendererHost } from './context';
import { Skeleton, Unsupported } from './fallbacks';
import type { Registry } from './registry';
import type { SurfaceStore } from './store';

function jsonEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => jsonEqual(item, b[index]))
    );
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && jsonEqual(a[key], b[key]))
  );
}

interface BoundaryProps {
  readonly resetKey: unknown;
  readonly fallback: ReactNode;
  readonly children: ReactNode;
}

interface BoundaryState {
  readonly failed: boolean;
  readonly resetKey: unknown;
}

class NodeBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: BoundaryState,
  ): Partial<BoundaryState> | null {
    return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

interface NodeLocation {
  readonly id: string;
  readonly depth: number;
}

const Node = memo(function Node({ id, depth }: NodeLocation) {
  const { store, host, registry } = useRendererContext();

  const selectElement = useCallback(() => {
    const surface = store.get();
    return surface === null ? undefined : getElement(surface, id);
  }, [store, id]);
  const element = useSyncExternalStore(store.subscribe, selectElement, selectElement);

  const condition = element?.visibleWhen;
  const selectVisible = useCallback(
    () =>
      condition === undefined ||
      jsonEqual(readPointer(store.get()?.state, condition.path), condition.equals),
    [store, condition],
  );
  const visible = useSyncExternalStore(store.subscribe, selectVisible, selectVisible);

  const entry =
    element === undefined ? undefined : registry.get(`${element.type}@${String(element.v)}`);
  const parsed = useMemo(
    () =>
      entry === undefined || element === undefined
        ? undefined
        : entry.def.props.safeParse(element.props),
    [entry, element],
  );

  const emit = useCallback(
    (event: string, payload: JsonValue = {}) => {
      const route = entry === undefined ? undefined : eventRoute(entry.def, event);
      const surface = store.get();
      if (route === undefined || route === 'local' || surface === null) return;
      const interaction = Interaction.safeParse({
        surfaceId: surface.surfaceId,
        rev: surface.rev,
        elementId: id,
        event,
        route,
        payload,
        clientEventId: globalThis.crypto.randomUUID(),
      });
      if (interaction.success) host.dispatch(interaction.data);
    },
    [entry, store, host, id],
  );

  if (element === undefined) return <Skeleton />;
  const identity = { elementId: id, type: element.type, v: element.v };
  if (depth > LIMITS.maxDepth) return <Unsupported {...identity} reason="depth" />;
  if (!visible) return null;
  if (entry === undefined) return <Unsupported {...identity} reason="unknown_component" />;
  if (parsed?.success !== true) return <Unsupported {...identity} reason="invalid_props" />;

  const View = entry.Component;
  const children = (element.children ?? []).map((childId) => (
    <Node key={childId} id={childId} depth={depth + 1} />
  ));
  return (
    <NodeBoundary resetKey={element} fallback={<Unsupported {...identity} reason="render_error" />}>
      <View id={id} props={parsed.data} emit={emit}>
        {children}
      </View>
    </NodeBoundary>
  );
});

export interface SurfaceRendererProps {
  readonly store: SurfaceStore;
  readonly host: RendererHost;
  readonly registry?: Registry;
}

export function SurfaceRenderer({ store, host, registry = catalogRegistry }: SurfaceRendererProps) {
  const selectRoot = useCallback(() => store.get()?.root ?? null, [store]);
  const root = useSyncExternalStore(store.subscribe, selectRoot, selectRoot);
  const value = useMemo(() => ({ store, host, registry }), [store, host, registry]);

  if (root === null) return null;
  return (
    <RendererContext value={value}>
      <Node id={root} depth={0} />
    </RendererContext>
  );
}
