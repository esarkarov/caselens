export const PACKAGE_NAME = '@caselens/agent';

export { FAKE_SCENARIOS, createFakeRunner } from './fake-runner';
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
export { AgentRunError } from './runner';
export type {
  AgentHooks,
  AgentRunErrorCode,
  AgentRunner,
  AgentSession,
  AgentSessionInput,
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
