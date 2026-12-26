import type {
  ReadToolName,
  ReadToolResult,
  SurfaceIssue,
  SurfaceToolResult,
  TabularData,
  ToolErrorCode,
  ToolName,
} from '@caselens/contracts';
import { z } from 'zod';

import type { AgentPorts, PolicyClauseHit } from './ports';
import type { AgentHooks, ToolFinishEvent } from './runner';

type HandlerResult =
  | { readonly kind: 'dataset'; readonly tool: ReadToolName; readonly result: ReadToolResult }
  | { readonly kind: 'surface'; readonly result: SurfaceToolResult };

interface ToolDefinition {
  readonly description: string;
  readonly schema: z.ZodType;
  execute(ports: AgentPorts, input: unknown): Promise<HandlerResult>;
}

const NoInput = z.strictObject({});

function defineTool<S extends z.ZodType>(
  description: string,
  schema: S,
  execute: (ports: AgentPorts, input: z.output<S>) => Promise<HandlerResult>,
): ToolDefinition {
  return {
    description,
    schema,
    execute: (ports, input) => execute(ports, input as z.output<S>),
  };
}

const store = async (
  ports: AgentPorts,
  tool: ReadToolName,
  data: TabularData,
): Promise<HandlerResult> => ({
  kind: 'dataset',
  tool,
  result: await ports.datasets.store({ ...data, toolName: tool }),
});

const policyRows = (hits: readonly PolicyClauseHit[]): TabularData => ({
  columns: [
    { key: 'clauseId', label: 'Clause id' },
    { key: 'clauseKey', label: 'Clause' },
    { key: 'title', label: 'Title' },
    { key: 'text', label: 'Text' },
  ],
  rows: hits.map((hit) => ({
    clauseId: hit.clauseId,
    clauseKey: hit.clauseKey,
    title: hit.title,
    text: hit.text,
  })),
});

export const TOOL_DEFINITIONS: Readonly<Record<ToolName, ToolDefinition>> = {
  getCase: defineTool(
    'Read the current case: reference, type, status, subject and the customer message. Takes no arguments; the case is fixed by the server.',
    NoInput,
    async (ports) => store(ports, 'getCase', await ports.caseData.getCase()),
  ),
  getOrder: defineTool(
    "Read the case's order: dates, carrier, shipping fee and items. Takes no arguments.",
    NoInput,
    async (ports) => store(ports, 'getOrder', await ports.caseData.getOrder()),
  ),
  getShipmentEvents: defineTool(
    "Read the carrier's shipment scans for the case's order. Takes no arguments.",
    NoInput,
    async (ports) => store(ports, 'getShipmentEvents', await ports.caseData.getShipmentEvents()),
  ),
  getCustomerHistory: defineTool(
    "Read the customer's earlier orders, contacts and security notes. Takes no arguments.",
    NoInput,
    async (ports) => store(ports, 'getCustomerHistory', await ports.caseData.getCustomerHistory()),
  ),
  searchPolicy: defineTool(
    'Search the active policy clauses by keywords. Returns clause ids you may cite.',
    z.strictObject({ query: z.string().trim().min(2).max(200) }),
    async (ports, input) =>
      store(ports, 'searchPolicy', policyRows(await ports.policy.searchPolicy(input.query))),
  ),
  publishSurface: defineTool(
    'Publish the complete surface for this case. The server validates it and returns issues if it is invalid.',
    z.strictObject({ surface: z.record(z.string(), z.unknown()) }),
    async (ports, input) => ({
      kind: 'surface',
      result: await ports.surface.publish(input.surface),
    }),
  ),
  patchSurface: defineTool(
    'Apply a patch to the stored surface. The server validates it and returns issues if it is invalid.',
    z.strictObject({ patch: z.record(z.string(), z.unknown()) }),
    async (ports, input) => ({ kind: 'surface', result: await ports.surface.patch(input.patch) }),
  ),
};

const LABELS: Readonly<Record<ReadToolName, string>> = {
  getCase: 'Case details',
  getOrder: 'Order',
  getShipmentEvents: 'Shipment events',
  getCustomerHistory: 'Customer history',
  searchPolicy: 'Policy clauses',
};

export interface ToolCall {
  readonly toolCallId: string;
  readonly tool: ToolName;
  readonly args: unknown;
}

export type ToolOutput =
  | { readonly ok: true; readonly data: ReadToolResult | { readonly rev: number } }
  | {
      readonly ok: false;
      readonly code: ToolErrorCode;
      readonly message: string;
      readonly issues?: readonly SurfaceIssue[];
    };

export function modelView(output: ToolOutput): unknown {
  if (output.ok) return output.data;
  return {
    ok: false,
    error: { code: output.code, message: output.message },
    ...(output.issues ? { issues: output.issues } : {}),
  };
}

export interface Toolbox {
  execute(call: ToolCall, allowed: readonly ToolName[]): Promise<ToolOutput>;
}

export interface ToolboxOptions {
  readonly ports: AgentPorts;
  readonly hooks: AgentHooks;
  readonly signal: AbortSignal;
  readonly now?: () => number;
}

const plural = (count: number, noun: string) => `${String(count)} ${noun}${count === 1 ? '' : 's'}`;

const describeInputError = (error: z.ZodError): string =>
  error.issues
    .slice(0, 3)
    .map((issue) =>
      issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
    )
    .join('; ')
    .slice(0, 300);

const codesOf = (issues: readonly SurfaceIssue[]): string =>
  [...new Set(issues.map((issue) => issue.code))].slice(0, 5).join(', ');

export function createToolbox({ ports, hooks, signal, now = Date.now }: ToolboxOptions): Toolbox {
  return {
    async execute(call, allowed) {
      signal.throwIfAborted();
      const startedAt = now();
      const decision = await hooks.onToolStarted({
        toolCallId: call.toolCallId,
        tool: call.tool,
        args: call.args,
      });

      const finish = async (
        output: ToolOutput,
        summary: string,
        extra: Pick<
          ToolFinishEvent,
          'datasetId' | 'rowCount' | 'previewRows' | 'cutColumns' | 'cause'
        > = {},
      ): Promise<ToolOutput> => {
        await hooks.onToolFinished({
          toolCallId: call.toolCallId,
          tool: call.tool,
          ok: output.ok,
          summary,
          durationMs: Math.max(0, now() - startedAt),
          ...(output.ok ? {} : { errorCode: output.code }),
          ...extra,
        });
        return output;
      };
      const reject = (code: ToolErrorCode, message: string, cause?: unknown) =>
        finish({ ok: false, code, message }, message, cause === undefined ? {} : { cause });

      if (!decision.allowed) return reject(decision.code, decision.message);
      if (!allowed.includes(call.tool)) {
        return reject('tool_not_allowed', `${call.tool} is not available in this phase`);
      }

      const definition = TOOL_DEFINITIONS[call.tool];
      const parsed = definition.schema.safeParse(call.args);
      if (!parsed.success) {
        return reject('invalid_input', `Invalid input: ${describeInputError(parsed.error)}`);
      }

      let handled: HandlerResult;
      try {
        handled = await definition.execute(ports, parsed.data);
      } catch (error) {
        signal.throwIfAborted();
        return reject('tool_error', `${call.tool} failed`, error);
      }

      if (handled.kind === 'dataset') {
        const { result } = handled;
        return finish(
          { ok: true, data: result },
          `${LABELS[handled.tool]}: ${plural(result.rowCount, 'row')}`,
          {
            datasetId: result.datasetId,
            rowCount: result.rowCount,
            previewRows: result.preview.length,
            ...(result.cutColumns === undefined ? {} : { cutColumns: result.cutColumns }),
          },
        );
      }
      if (handled.result.ok) {
        return finish(
          { ok: true, data: { rev: handled.result.rev } },
          `Surface accepted (rev ${String(handled.result.rev)})`,
        );
      }
      const { issues } = handled.result;
      return finish(
        { ok: false, code: 'surface_invalid', message: 'The surface was rejected', issues },
        `Surface rejected: ${plural(issues.length, 'issue')} (${codesOf(issues)})`,
      );
    },
  };
}
