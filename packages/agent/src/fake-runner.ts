import type {
  AgentPhase,
  CaseSummary,
  ReadToolName,
  ReadToolResult,
  RunUsage,
} from '@caselens/contracts';

import { PROPOSAL_SCENARIOS, buildProposalSurface, isProposalScenario } from './fake-proposals';
import { buildCaseSurface, buildInvalidSurface, describeFindings } from './fake-surface';
import { nextRequestPassesBudget } from './input-budget';
import {
  AgentRunError,
  type AgentRunner,
  type AgentSession,
  type AgentSessionInput,
  type PhaseOutcome,
  type PhaseRequest,
} from './runner';
import { createToolbox, type ToolOutput } from './tools';

export const FAKE_SCENARIOS = [
  'happy',
  'repair',
  'invalid',
  'tool-failure',
  'slow',
  'stall',
  'runaway',
  ...PROPOSAL_SCENARIOS,
] as const;
export type FakeScenario = (typeof FAKE_SCENARIOS)[number];

export interface FakeRunnerOptions {
  readonly scenario?: FakeScenario | ((summary: CaseSummary) => FakeScenario);
  readonly stepDelayMs?: number;
  readonly slowStepDelayMs?: number;
  readonly stallPhase?: AgentPhase;
}

const STEP_USAGE: RunUsage = { inputTokens: 120, outputTokens: 40 };
const RUNAWAY_USAGE: RunUsage = { inputTokens: 200, outputTokens: 1000 };

function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error('The run was aborted');
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function untilAborted(signal: AbortSignal): Promise<never> {
  signal.throwIfAborted();
  return new Promise((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(abortReason(signal));
      },
      { once: true },
    );
  });
}

const POLICY_QUERY: Readonly<Record<CaseSummary['type'], string>> = {
  late_delivery: 'late delivery refund',
  damaged_item: 'damaged item',
  account_access: 'account security',
  missing_information: 'missing information',
  conflicting_events: 'missing information',
};

function resolveScenario(options: FakeRunnerOptions, summary: CaseSummary): FakeScenario {
  const { scenario = 'happy' } = options;
  return typeof scenario === 'function' ? scenario(summary) : scenario;
}

/** What a run of the fake runner stores as its model. A real one has its provider in front. */
export const FAKE_MODEL = 'fake';

export function createFakeRunner(options: FakeRunnerOptions = {}): AgentRunner {
  return {
    model: FAKE_MODEL,
    createSession: (input) => new FakeSession(input, options),
  };
}

class FakeSession implements AgentSession {
  private readonly scenario: FakeScenario;
  private readonly toolbox;
  private readonly datasets = new Map<ReadToolName, ReadToolResult>();
  private readonly delayMs: number;
  private readonly stallPhase: AgentPhase;
  private callSeq = 0;
  private lastText = '';

  constructor(
    private readonly input: AgentSessionInput,
    options: FakeRunnerOptions,
  ) {
    this.scenario = resolveScenario(options, input.caseSummary);
    this.delayMs =
      this.scenario === 'slow'
        ? (options.slowStepDelayMs ?? 200)
        : this.scenario === 'runaway'
          ? Math.max(options.stepDelayMs ?? 0, 1)
          : (options.stepDelayMs ?? 0);
    this.stallPhase = options.stallPhase ?? 'gathering';
    this.toolbox = createToolbox({
      ports: input.ports,
      hooks: input.hooks,
      signal: input.signal,
    });
    for (const prior of input.priorDatasets) this.datasets.set(prior.tool, prior.result);
  }

  async runPhase(request: PhaseRequest): Promise<PhaseOutcome> {
    if (this.scenario === 'stall' && request.phase === this.stallPhase) {
      return untilAborted(this.input.signal);
    }
    switch (request.phase) {
      case 'gathering':
        return this.gather(request);
      case 'analyzing':
        return this.analyze(request);
      case 'composing':
        return this.compose(request);
    }
  }

  private async step(usage: RunUsage = STEP_USAGE): Promise<void> {
    await sleep(this.delayMs, this.input.signal);
    await this.input.hooks.onStep(usage);
  }

  private async call(
    request: PhaseRequest,
    tool: PhaseRequest['tools'][number],
    args: unknown,
  ): Promise<ToolOutput> {
    this.callSeq += 1;
    return this.toolbox.execute(
      { toolCallId: `call_${String(this.callSeq)}`, tool, args },
      request.tools,
    );
  }

  private async gather(request: PhaseRequest): Promise<PhaseOutcome> {
    if (this.scenario === 'runaway') {
      for (;;) {
        await this.step(RUNAWAY_USAGE);
        await this.call(request, 'getCase', {});
      }
    }
    if (this.scenario === 'tool-failure') {
      await this.step();
      const output = await this.call(request, 'getShipmentEvents', {
        caseId: 'cas_00000000000000000000000000000000',
      });
      if (!output.ok) throw new AgentRunError('tool_failed', output.message);
    }

    const { orderRef } = this.input.caseSummary;
    const plan: { tool: ReadToolName; args: unknown }[] = [
      { tool: 'getCase', args: {} },
      ...(orderRef === null
        ? []
        : [
            { tool: 'getOrder' as const, args: {} },
            { tool: 'getShipmentEvents' as const, args: {} },
          ]),
      { tool: 'getCustomerHistory', args: {} },
      { tool: 'searchPolicy', args: { query: POLICY_QUERY[this.input.caseSummary.type] } },
    ];

    let steps = 0;
    let inputTokens = 0;
    let previousRequestTokens = 0;
    let outputTokens = 0;
    for (const { tool, args } of plan) {
      if (this.datasets.has(tool)) continue;
      if (steps >= request.limits.maxSteps) return { stop: 'step_limit' };
      if (outputTokens >= request.limits.maxOutputTokens) return { stop: 'token_limit' };
      if (
        nextRequestPassesBudget(inputTokens, previousRequestTokens, request.limits.maxInputTokens)
      ) {
        return { stop: 'token_limit' };
      }
      await this.step();
      steps += 1;
      inputTokens += STEP_USAGE.inputTokens;
      previousRequestTokens = STEP_USAGE.inputTokens;
      outputTokens += STEP_USAGE.outputTokens;
      const output = await this.call(request, tool, args);
      if (!output.ok) throw new AgentRunError('tool_failed', output.message);
      if ('datasetId' in output.data) this.datasets.set(tool, output.data);
    }
    return { stop: 'done' };
  }

  private async analyze(request: PhaseRequest): Promise<PhaseOutcome> {
    if (request.limits.maxSteps < 1) return { stop: 'step_limit' };
    await this.step();
    this.lastText = describeFindings(this.input.caseSummary, this.datasets);
    await this.input.hooks.onText(this.lastText);
    return { stop: 'done' };
  }

  private async compose(request: PhaseRequest): Promise<PhaseOutcome> {
    const { caseSummary, dataBlocks = [] } = this.input;
    const valid = isProposalScenario(this.scenario)
      ? buildProposalSurface(this.scenario, caseSummary, this.datasets, dataBlocks)
      : buildCaseSurface(caseSummary, this.datasets);
    const invalid = buildInvalidSurface(valid);
    let steps = 0;
    for (let attempt = 0; ; attempt += 1) {
      if (steps >= request.limits.maxSteps) return { stop: 'step_limit' };
      await this.step();
      steps += 1;
      const useInvalid =
        this.scenario === 'invalid' || (this.scenario === 'repair' && attempt === 0);
      const output = await this.call(request, 'publishSurface', {
        surface: useInvalid ? invalid : valid,
      });
      if (output.ok) {
        await this.input.hooks.onText(
          `The case view is ready. It shows the evidence for ${this.input.caseSummary.externalRef}.`,
        );
        return { stop: 'done' };
      }
      if (output.code !== 'surface_invalid') throw new AgentRunError('tool_failed', output.message);
    }
  }
}
