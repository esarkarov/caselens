import { createLanguageModel, createSdkRunner } from '@caselens/agent';

import { refuseProduction } from '../platform/config';
import type { FailureFields } from '../platform/logging';
import { printEvents, runSeededCase } from './agent-case';
import { providerFailureLine, recordingFailures } from './provider-failure-line';
import { runScript } from './run-script';

const DEFAULT_CASE = 'HG-1001';

runScript('agent:smoke', async (config, logger) => {
  refuseProduction(config, 'agent:smoke');
  const { model, apiKey, provider } = config.agent;
  if (model === undefined || apiKey === undefined) {
    process.stdout.write(
      'agent:smoke skipped: set AGENT_MODEL and AGENT_API_KEY to run one seeded case against a real provider. Live-model behavior is unverified.\n',
    );
    return;
  }
  const externalRef = process.argv[2] ?? DEFAULT_CASE;
  const configured = createLanguageModel({ provider, model, apiKey });
  const failures: FailureFields[] = [];
  const result = await runSeededCase({
    config,
    logger,
    externalRef,
    runner: recordingFailures(
      createSdkRunner({ model: configured.model, name: configured.name }),
      failures,
    ),
  });
  printEvents(result);

  const { summary, events } = result;
  const publishes = events.filter(
    (event) => event.type === 'tool.finished' && event.payload.tool === 'publishSurface',
  );
  const rejected = publishes.filter((event) => event.payload.ok === false).length;
  const steps = events.filter((event) => event.type === 'tool.started').length;
  const lines = [
    `case: ${externalRef}  model: ${summary.model}`,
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
