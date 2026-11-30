import {
  Component,
  createContext,
  memo,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { z } from 'zod';
import type { ComponentDef, EventRoute } from './catalog';
import { getElement, LIMITS, type JsonValue, type Surface } from './ui-schema';

/* ---------- store: one immutable Surface, subscribers read slices of it ---------- */

export interface SurfaceStore {
  get(): Surface | null;
  set(next: Surface | null): void;
  subscribe(listener: () => void): () => void;
}

export function createSurfaceStore(initial: Surface | null = null): SurfaceStore {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next) {
      current = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/* ---------- registry: the only way a type string becomes code ---------- */

export interface NodeProps<P = Record<string, unknown>> {
  id: string;
  props: P;
  emit: (event: string, payload?: unknown) => void;
  children?: ReactNode;
}

export interface RegistryEntry {
  def: ComponentDef;
  Component: ComponentType<NodeProps>;
}
export type Registry = ReadonlyMap<string, RegistryEntry>;

export function register<P extends z.ZodType>(
  def: ComponentDef<P>,
  Component: ComponentType<NodeProps<z.output<P>>>,
): [string, RegistryEntry] {
  return [`${def.type}@${def.version}`, { def, Component: Component as unknown as ComponentType<NodeProps> }];
}

/* ---------- interactions leaving the renderer ---------- */

export interface Interaction {
  surfaceId: string;
  rev: number;
  elementId: string;
  event: string;
  route: Exclude<EventRoute, 'local'>;
  payload: unknown;
  clientEventId: string;
}
export type Dispatch = (interaction: Interaction) => void;

interface RenderContext {
  store: SurfaceStore;
  registry: Registry;
  dispatch: Dispatch;
}
const Ctx = createContext<RenderContext | null>(null);
const useRenderContext = (): RenderContext => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('SurfaceRenderer missing');
  return ctx;
};

/* ---------- helpers ---------- */

export function readPointer(state: Record<string, JsonValue> | undefined, pointer: string): JsonValue | undefined {
  let node: JsonValue | undefined = state;
  for (const raw of pointer.split('/').slice(1)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (typeof node !== 'object' || node === null || Array.isArray(node) || !Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return node;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Relative paths and allowlisted https hosts only; everything else is dropped. */
export function safeHref(raw: string, allowedHosts: ReadonlySet<string>): string | null {
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && allowedHosts.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

/* ---------- fallbacks ---------- */

const Unsupported = ({ what, reason }: { what: string; reason: string }) => (
  <div role="note" data-fallback={reason}>
    Unsupported element: {what}
  </div>
);
const Skeleton = () => <div aria-busy="true" data-fallback="pending" />;

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/* ---------- the recursive node ---------- */

const Node = memo(function Node({ id, depth }: { id: string; depth: number }) {
  const { store, registry, dispatch } = useRenderContext();
  // The server snapshot must equal the client snapshot, or SSR renders nothing and hydration mismatches.
  const selectEl = () => {
    const s = store.get();
    return s ? getElement(s, id) : undefined;
  };
  const selectState = () => store.get()?.state;
  const el = useSyncExternalStore(store.subscribe, selectEl, selectEl);
  const state = useSyncExternalStore(store.subscribe, selectState, selectState);

  if (depth > LIMITS.maxDepth) return <Unsupported what={id} reason="depth" />;
  if (!el) return <Skeleton />; // referenced by a parent but not streamed yet
  if (el.visibleWhen && !sameJson(readPointer(state, el.visibleWhen.path), el.visibleWhen.equals)) return null;

  const entry = registry.get(`${el.type}@${el.v}`);
  if (!entry) return <Unsupported what={el.type} reason="unknown_component" />;

  const parsed = entry.def.props.safeParse(el.props); // defense in depth: client re-validates
  if (!parsed.success) return <Unsupported what={el.type} reason="invalid_props" />;

  const emit = (event: string, payload?: unknown) => {
    const route = Object.hasOwn(entry.def.events, event) ? entry.def.events[event] : undefined;
    const surface = store.get();
    if (!route || route === 'local' || !surface) return; // undeclared events never leave the browser
    dispatch({
      surfaceId: surface.surfaceId,
      rev: surface.rev,
      elementId: id,
      event,
      route,
      payload,
      clientEventId: crypto.randomUUID(),
    });
  };

  const { Component: View } = entry;
  return (
    <Boundary fallback={<Unsupported what={el.type} reason="render_error" />}>
      <View id={id} props={parsed.data as Record<string, unknown>} emit={emit}>
        {el.children?.map((childId) => <Node key={childId} id={childId} depth={depth + 1} />)}
      </View>
    </Boundary>
  );
});

export function SurfaceRenderer(props: RenderContext) {
  const { store, registry, dispatch } = props;
  const selectRoot = () => store.get()?.root;
  const rootId = useSyncExternalStore(store.subscribe, selectRoot, selectRoot);
  const value = useMemo(() => ({ store, registry, dispatch }), [store, registry, dispatch]);
  if (!rootId) return null;
  return (
    <Ctx.Provider value={value}>
      <Boundary fallback={<Unsupported what="surface" reason="render_error" />}>
        <Node id={rootId} depth={0} />
      </Boundary>
    </Ctx.Provider>
  );
}
