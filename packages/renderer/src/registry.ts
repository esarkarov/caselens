import { componentKey, type ComponentDef } from '@caselens/catalog';
import type { JsonValue } from '@caselens/contracts';
import type { ComponentType, ReactNode } from 'react';

export type PropsOf<D extends ComponentDef> = Extract<
  ReturnType<D['props']['safeParse']>,
  { success: true }
>['data'];

export interface NodeProps<P> {
  readonly id: string;
  readonly props: P;
  readonly emit: (event: string, payload?: JsonValue) => void;
  readonly children: readonly ReactNode[];
}

export interface RegistryEntry {
  readonly def: ComponentDef;
  readonly Component: ComponentType<NodeProps<unknown>>;
}

export type Registry = ReadonlyMap<string, RegistryEntry>;

export function register<D extends ComponentDef>(
  def: D,
  Component: ComponentType<NodeProps<PropsOf<D>>>,
): readonly [string, RegistryEntry] {
  return [
    componentKey(def.type, def.version),
    { def, Component: Component as ComponentType<NodeProps<unknown>> },
  ];
}

export const createRegistry = (entries: Iterable<readonly [string, RegistryEntry]>): Registry =>
  new Map(entries);
