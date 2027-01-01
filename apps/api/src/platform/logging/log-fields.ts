import { AsyncLocalStorage } from 'node:async_hooks';

/** The fixed names of what writes outside a request and a run. */
export type LogComponent =
  | 'approval-expiry'
  | 'auth'
  | 'database'
  | 'event-feed'
  | 'process'
  | 'run-reaper'
  | 'shutdown'
  | 'startup';

/** The one definition of the names that place a log line (ADR 0014, D6). */
export interface LogFields {
  readonly component?: LogComponent;
  readonly requestId?: string;
  /** Method and pattern, never the path with its ids and never a query string. */
  readonly route?: string;
  readonly organizationId?: string;
  readonly userId?: string;
  readonly sessionId?: string;
  readonly runId?: string;
}

interface Scope {
  fields: LogFields;
  readonly onAdd?: (added: LogFields) => void;
}

const scopes = new AsyncLocalStorage<Scope>();

/** Runs `work` so that every line it writes, now or later, carries `fields` and no outer ones. */
export function withLogFields<T>(fields: LogFields, work: () => T): T {
  return scopes.run({ fields }, work);
}

/** Adds what has just become known to the lines of the current scope; a known field stays. */
export function addLogFields(fields: LogFields): void {
  const scope = scopes.getStore();
  if (!scope) return;
  const known = scope.fields;
  const added: LogFields = Object.fromEntries(
    Object.entries(fields).filter(([name]) => !Object.hasOwn(known, name)),
  );
  scope.fields = { ...known, ...added };
  scope.onAdd?.(added);
}

export const currentLogFields = (): LogFields => scopes.getStore()?.fields ?? {};

export interface LogScope {
  run(work: () => void): void;
}

/** A scope that can be entered again, for work whose events do not carry it, such as a body. */
export function createLogScope(fields: LogFields, onAdd: (added: LogFields) => void): LogScope {
  const scope: Scope = { fields, onAdd };
  return {
    run(work) {
      scopes.run(scope, work);
    },
  };
}
