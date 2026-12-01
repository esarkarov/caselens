import { randomUUID } from 'node:crypto';

import { FAKE_SCENARIOS, createFakeRunner, type FakeScenario } from '@caselens/agent';
import { Role, type Principal } from '@caselens/contracts';
import { and, asc, cases, createDatabase, eq, events, member } from '@caselens/db';

import { ConfigError, refuseProduction } from '../platform/config';
import { createAgentRuntime } from '../runtime';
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

  const database = createDatabase(config.database.url, { maxConnections: 4 });
  try {
    const { db } = database;
    const [found] = await db.select().from(cases).where(eq(cases.externalRef, externalRef));
    if (!found) throw new ConfigError(`No case ${externalRef}. Run pnpm db:seed first.`);

    const members = await db
      .select({ userId: member.userId, role: member.role })
      .from(member)
      .where(eq(member.organizationId, found.organizationId));
    const candidates = members.flatMap((entry) => {
      const role = Role.safeParse(entry.role);
      return role.success && role.data !== 'admin'
        ? [{ userId: entry.userId, role: role.data }]
        : [];
    });
    const chosen =
      candidates.find((c) => c.role === 'manager' || c.role === 'tier2') ??
      candidates.find((c) => c.userId === found.assigneeUserId);
    if (!chosen) throw new ConfigError(`No member can see case ${externalRef}.`);
    const principal: Principal = { ...chosen, organizationId: found.organizationId };

    const runtime = createAgentRuntime({
      db,
      logger,
      runner: createFakeRunner({ scenario }),
      heartbeatIntervalMs: config.runs.heartbeatIntervalMs,
      staleAfterMs: config.runs.staleAfterMs,
    });
    const session = await runtime.sessions.getOrCreateSession(
      found.organizationId,
      found.id,
      principal.userId,
    );
    const handle = await runtime.runs.startRun(principal, {
      sessionId: session.id,
      content: `Investigate case ${externalRef}`,
      clientMsgId: randomUUID(),
      requestId: `script-${randomUUID().slice(0, 8)}`,
    });
    const summary = await handle.done;

    const rows = await db
      .select({ seq: events.seq, type: events.type, payload: events.payload })
      .from(events)
      .where(and(eq(events.sessionId, session.id), eq(events.runId, summary.id)))
      .orderBy(asc(events.seq));
    for (const row of rows) {
      const payload = JSON.stringify(row.payload);
      process.stdout.write(
        `${String(row.seq).padStart(3)}  ${row.type.padEnd(17)} ${payload.slice(0, 110)}\n`,
      );
    }
    process.stdout.write(
      `\nrun ${summary.id}: ${summary.status}${summary.errorCode ? ` (${summary.errorCode})` : ''}, ` +
        `${String(summary.inputTokens)} in / ${String(summary.outputTokens)} out tokens\n`,
    );
  } finally {
    await database.close();
  }
});
