'use client';

import { eventRoute, getElement, readPointer } from '@caselens/catalog';
import { Interaction, LIMITS, type JsonValue } from '@caselens/contracts';
import { Component, memo, useCallback, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import { catalogRegistry } from './catalog-registry';
import { RendererContext, useRendererContext, type RendererHost } from './context';
import { FOCUS_RING, cx } from './components/styles';
import { Skeleton, Unsupported } from './fallbacks';
import { SHOW_PASSAGE, jsonEqual, passageAnchor } from './passages';
import type { Registry } from './registry';
import type { SurfaceStore } from './store';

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
  /** At the top level of the view, where the label of a passage stands in the margin (R-3). */
  readonly top: boolean;
}

const Node = memo(function Node({ id, depth, top }: NodeLocation) {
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
  if (entry === undefined) {
    return <Unsupported {...identity} reason="unknown_component" outdated />;
  }
  if (parsed?.success !== true) {
    const outdated = parsed?.error.issues.some(({ code }) => code === 'unrecognized_keys');
    return <Unsupported {...identity} reason="invalid_props" outdated={outdated === true} />;
  }

  const View = entry.Component;
  const column = depth === 0 && element.type === 'Stack' && element.props['direction'] !== 'row';
  const children = (element.children ?? []).map((childId) => (
    <Node key={childId} id={childId} depth={depth + 1} top={column} />
  ));
  const node = (
    <NodeBoundary resetKey={element} fallback={<Unsupported {...identity} reason="render_error" />}>
      <View id={id} props={parsed.data} emit={emit}>
        {children}
      </View>
    </NodeBoundary>
  );
  if (entry.def.children !== 'none') return node;
  return (
    <div
      id={passageAnchor(id)}
      tabIndex={-1}
      data-margin={top ? '' : undefined}
      className={cx('min-w-0 scroll-mt-[var(--passage-offset,1rem)] empty:hidden', FOCUS_RING)}
    >
      {node}
    </div>
  );
});

/** Runs last: a set of tabs between the passage and the view has opened the right one by now. */
function takeFocus(event: Event): void {
  if (!(event.target instanceof HTMLElement)) return;
  event.target.scrollIntoView({ block: 'start' });
  event.target.focus({ preventScroll: true });
}

function listenForPassages(view: HTMLElement | null) {
  view?.addEventListener(SHOW_PASSAGE, takeFocus);
  return () => {
    view?.removeEventListener(SHOW_PASSAGE, takeFocus);
  };
}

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
      <div ref={listenForPassages} className="@container/surface min-w-0">
        <div data-view="" className="@min-[600px]/surface:pl-31">
          <Node id={root} depth={0} top />
        </div>
      </div>
    </RendererContext>
  );
}
