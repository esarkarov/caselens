import type { EventRoute } from '@caselens/contracts';
import type { z } from 'zod';

export type ChildPolicy = 'none' | 'any' | readonly string[];

export interface ComponentDef<P extends z.ZodType = z.ZodType> {
  readonly type: string;
  readonly version: number;
  readonly group: 'layout' | 'content' | 'data' | 'input' | 'action';
  readonly description: string;
  readonly props: P;
  readonly children: ChildPolicy;
  readonly events: Readonly<Record<string, EventRoute>>;
  readonly checkChildren?: (props: z.output<P>, childIds: readonly string[]) => string | undefined;
}

export const defineComponent = <P extends z.ZodType>(def: ComponentDef<P>): ComponentDef<P> =>
  Object.freeze({ ...def, events: Object.freeze({ ...def.events }) });

export const componentKey = (type: string, version: number): string => `${type}@${String(version)}`;

export function eventRoute(def: ComponentDef, event: string): EventRoute | undefined {
  return Object.hasOwn(def.events, event) ? def.events[event] : undefined;
}
