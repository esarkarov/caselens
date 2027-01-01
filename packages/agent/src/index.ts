export const PACKAGE_NAME = '@caselens/agent';

export { estimateCostMicros, type ModelPrices } from './cost';
export { CUT_MARK, MAX_CUSTOMER_TEXT_CHARS, cutText } from './cut-text';
export { nextRequestPassesBudget } from './input-budget';
export {
  AGENT_PROVIDERS,
  createLanguageModel,
  type AgentLanguageModel,
  type AgentProvider,
  type ConfiguredModel,
  type LanguageModelConfig,
} from './model';
export {
  EXAMPLE_SURFACE,
  MAX_DATA_BLOCKS,
  MAX_DATA_BLOCK_CHARS,
  UNTRUSTED_CLOSE,
  UNTRUSTED_OPEN,
  buildCaseMessage,
  buildPhaseMessage,
  buildSystemPrompt,
  escapeData,
  untrusted,
} from './prompts';
export { createSdkRunner, type SdkRunnerOptions } from './sdk-runner';
export {
  failingModel,
  hangingModel,
  scriptedModel,
  type ScriptEntry,
  type ScriptedStep,
} from './scripted-model';
export { FAKE_MODEL, FAKE_SCENARIOS, createFakeRunner } from './fake-runner';
export type { FakeRunnerOptions, FakeScenario } from './fake-runner';
export type {
  AgentPorts,
  CaseDataPort,
  CurrentSurface,
  DatasetPort,
  PolicyClauseHit,
  PolicyPort,
  StoreDatasetInput,
  SurfacePort,
} from './ports';
export { AgentRunError, DATA_BLOCK_NAMES } from './runner';
export type {
  AgentHooks,
  AgentRunErrorCode,
  AgentRunner,
  AgentSession,
  AgentSessionInput,
  DataBlock,
  DataBlockName,
  ModelWarningCode,
  PhaseOutcome,
  PhaseRequest,
  PhaseStop,
  PriorDataset,
  ToolDecision,
  ToolFinishEvent,
  ToolStartEvent,
} from './runner';
export { TOOL_DEFINITIONS, createToolbox, modelView } from './tools';
export type { ToolCall, ToolOutput, Toolbox, ToolboxOptions } from './tools';
