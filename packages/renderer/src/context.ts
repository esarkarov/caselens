import { readPointer } from '@caselens/catalog';
import type {
  ActionRef,
  DatasetRowsPage,
  Interaction,
  JsonValue,
  PolicyClause,
} from '@caselens/contracts';
import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';

import type { Registry } from './registry';
import type { SurfaceStore } from './store';

export type UnsupportedReason = 'unknown_component' | 'invalid_props' | 'render_error' | 'depth';

export interface UnsupportedReport {
  readonly elementId: string;
  readonly type: string;
  readonly v: number;
  readonly reason: UnsupportedReason;
}

export interface RendererHost {
  readonly dispatch: (interaction: Interaction) => void;
  readonly loadDatasetPage: (
    datasetId: string,
    cursor: string | null,
    limit: number,
  ) => Promise<DatasetRowsPage>;
  readonly resolvePolicyClause: (clauseId: string) => Promise<PolicyClause | null>;
  /** The server's summary, or in words why the server would not take the action; null: unknown. */
  readonly describeAction: (
    action: ActionRef,
  ) => Promise<string | { readonly unavailable: string } | null>;
  readonly allowedLinkHosts: ReadonlySet<string>;
  readonly onUnsupported: (report: UnsupportedReport) => void;
}

interface RendererContextValue {
  readonly store: SurfaceStore;
  readonly host: RendererHost;
  readonly registry: Registry;
}

export const RendererContext = createContext<RendererContextValue | null>(null);

export function useRendererContext(): RendererContextValue {
  const value = useContext(RendererContext);
  if (value === null) throw new Error('Catalog components must render inside SurfaceRenderer');
  return value;
}

export const useHost = (): RendererHost => useRendererContext().host;

export const useStore = (): SurfaceStore => useRendererContext().store;

export function useStateValue(pointer: string): JsonValue | undefined {
  const { store } = useRendererContext();
  const select = useCallback(() => readPointer(store.get()?.state, pointer), [store, pointer]);
  return useSyncExternalStore(store.subscribe, select, select);
}
