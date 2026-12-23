import { FAKE_SCENARIOS, createFakeRunner, type FakeScenario } from '@caselens/agent';

import { ConfigError, refuseProduction } from '../platform/config';
import { runCostPolicy } from '../runtime';
import { printEvents, runSeededCase } from './agent-case';
import { runScript } from './run-script';

const USAGE = `Usage: pnpm agent:run-fake <caseExternalRef> [${FAKE_SCENARIOS.join('|')}]`;

function parseScenario(value: string | undefined): FakeScenario {
  if (value === undefined) return 'happy';
  const found = FAKE_SCENARIOS.find((scenario) => scenario === value);
  if (!found) throw new ConfigError(`Unknown scenario "${value}". ${USAGE}`);
  return found;
}

runScript('agent:run-fake', async (config, logger) => {
  refuseProduction(config, 'agent:run-fake');
  const [externalRef, scenarioArg] = process.argv.slice(2);
  if (externalRef === undefined) throw new ConfigError(USAGE);
  const scenario = parseScenario(scenarioArg);

  const result = await runSeededCase({
    config,
    logger,
    externalRef,
    runner: createFakeRunner({ scenario }),
    costPolicy: runCostPolicy(config.agent, 'fake'),
  });
  printEvents(result);
  const { summary } = result;
  process.stdout.write(
    `\nrun ${summary.id}: ${summary.status}${summary.errorCode ? ` (${summary.errorCode})` : ''}, ` +
      `${String(summary.inputTokens)} in / ${String(summary.outputTokens)} out tokens\n`,
  );
});
