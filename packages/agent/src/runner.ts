import type {
  AgentPhase,
  CaseSummary,
  ReadToolName,
  ReadToolResult,
  RunUsage,
  SurfaceIssue,
  ToolErrorCode,
  ToolName,
} from '@caselens/contracts';

import type { AgentPorts } from './ports';

export interface ToolStartEvent {
  readonly toolCallId: string;
  readonly tool: ToolName;
  readonly args: unknown;
}

export interface ToolFinishEvent {
  readonly toolCallId: string;
  readonly tool: ToolName;
  readonly ok: boolean;
  readonly summary: string;
  readonly durationMs: number;
  readonly datasetId?: string;
  readonly rowCount?: number;
  /** How many of the rows the model received. */
  readonly previewRows?: number;
  readonly cutColumns?: readonly string[];
  readonly errorCode?: ToolErrorCode;
  readonly cause?: unknown;
}

export type ToolDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly code: ToolErrorCode; readonly message: string };

export interface AgentHooks {
  onToolStarted(event: ToolStartEvent): Promise<ToolDecision>;
  onToolFinished(event: ToolFinishEvent): Promise<void>;
  onText(text: string): Promise<void>;
  onStep(usage: RunUsage): Promise<void>;
}

export interface PhaseRequest {
  readonly phase: AgentPhase;
  readonly tools: readonly ToolName[];
  /** What is left of the run's budgets when the phase begins. */
  readonly limits: {
    readonly maxSteps: number;
    readonly maxInputTokens: number;
    readonly maxOutputTokens: number;
  };
  readonly repairIssues?: readonly SurfaceIssue[];
}

/** `cut_off`: a composing response reached the output limit, so none of its calls ran. */
export type PhaseStop = 'done' | 'step_limit' | 'token_limit' | 'cut_off';

export interface PhaseOutcome {
  readonly stop: PhaseStop;
}

export interface PriorDataset {
  readonly tool: ReadToolName;
  readonly result: ReadToolResult;
}

/** The only labels a server-written data block may carry; nothing from a request or the model. */
export const DATA_BLOCK_NAMES = ['interaction', 'decision_note', 'action_history'] as const;
export type DataBlockName = (typeof DATA_BLOCK_NAMES)[number];

export interface DataBlock {
  readonly name: DataBlockName;
  readonly data: string;
}

export interface AgentSessionInput {
  readonly caseSummary: CaseSummary;
  readonly userMessage: string;
  /** Server-written context, each rendered in its own labeled untrusted block. */
  readonly dataBlocks?: readonly DataBlock[];
  readonly priorDatasets: readonly PriorDataset[];
  readonly ports: AgentPorts;
  readonly hooks: AgentHooks;
  readonly signal: AbortSignal;
}

export interface AgentSession {
  runPhase(request: PhaseRequest): Promise<PhaseOutcome>;
}

export interface AgentRunner {
  readonly model: string;
  createSession(input: AgentSessionInput): AgentSession;
}

export type AgentRunErrorCode = 'tool_failed' | 'provider_error';

export class AgentRunError extends Error {
  override readonly name = 'AgentRunError';

  constructor(
    readonly code: AgentRunErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}
