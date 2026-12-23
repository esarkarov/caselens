import { createLanguageModel, createSdkRunner, type AgentRunner } from '@caselens/agent';

import { refuseProduction } from '../platform/config';
import { AppError } from '../platform/errors';
import type { FailureFields } from '../platform/logging';
import { MODEL_OFF_RUNNER, logRunCostPolicy, runCostPolicy } from '../runtime';
import { printEvents, runSeededCase, type CaseRunResult } from './agent-case';
import { providerFailureLine, recordingFailures } from './provider-failure-line';
import { runScript } from './run-script';

const DEFAULT_CASE = 'HG-1001';

runScript('agent:smoke', async (config, logger) => {
  refuseProduction(config, 'agent:smoke');
  const { model, apiKey, provider, modelCallsOff } = config.agent;
  if (!modelCallsOff && (model === undefined || apiKey === undefined)) {
    process.stdout.write(
      'agent:smoke skipped: set AGENT_MODEL and AGENT_API_KEY to run one seeded case against a real provider. Live-model behavior is unverified.\n',
    );
    return;
  }
  const costPolicy = runCostPolicy(config.agent, 'sdk');
  logRunCostPolicy(logger, costPolicy);
  const externalRef = process.argv[2] ?? DEFAULT_CASE;
  const failures: FailureFields[] = [];
  let runner: AgentRunner = MODEL_OFF_RUNNER;
  if (!modelCallsOff && model !== undefined && apiKey !== undefined) {
    const configured = createLanguageModel({ provider, model, apiKey });
    runner = recordingFailures(
      createSdkRunner({ model: configured.model, name: configured.name }),
      failures,
    );
  }

  let result: CaseRunResult;
  try {
    result = await runSeededCase({ config, logger, externalRef, runner, costPolicy });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    process.stdout.write(
      `\nrun refused (${String(error.statusCode)} ${error.code}): ${error.message}\n`,
    );
    process.exitCode = 1;
    return;
  }
  printEvents(result);

  const { summary, events } = result;
  const publishes = events.filter(
    (event) => event.type === 'tool.finished' && event.payload.tool === 'publishSurface',
  );
  const rejected = publishes.filter((event) => event.payload.ok === false).length;
  const steps = events.filter((event) => event.type === 'tool.started').length;
  const lines = [
    `case: ${externalRef}  model: ${summary.model}`,
    ...(modelCallsOff ? ['kill switch: on, no model was called'] : []),
    `status: ${summary.status}${summary.errorCode ? ` (${summary.errorCode})` : ''}`,
    providerFailureLine(failures.at(-1)),
    `surface valid on first attempt: ${String(publishes.length > 0 && rejected === 0 && publishes[0]?.payload.ok === true)}`,
    `publish attempts: ${String(publishes.length)} (rejected: ${String(rejected)})`,
    `tool calls: ${String(steps)}`,
    `tokens: ${String(summary.inputTokens)} in / ${String(summary.outputTokens)} out`,
    `cost (micros): ${summary.costMicros === null ? 'not configured' : String(summary.costMicros)}`,
    `duration: ${(result.durationMs / 1000).toFixed(1)} s`,
  ];
  process.stdout.write(`\n${lines.join('\n')}\n`);
});
