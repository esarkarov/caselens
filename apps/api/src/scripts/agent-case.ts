import { randomUUID } from 'node:crypto';

import type { AgentRunner } from '@caselens/agent';
import { Role, type Principal } from '@caselens/contracts';
import { and, asc, cases, createDatabase, eq, events, member } from '@caselens/db';
import type { Logger } from 'pino';

import type { RunSummary } from '../features/runs';
import { createAuth } from '../platform/auth';
import { ConfigError, type Config } from '../platform/config';
import { createAgentRuntime, type RunCostPolicy } from '../runtime';

export interface CaseRunResult {
  readonly summary: RunSummary;
  readonly durationMs: number;
  readonly events: readonly { seq: number; type: string; payload: Record<string, unknown> }[];
}

/**
 * Starts one run on a seeded case through the runs service, so the same checks apply as to a
 * request: the kill switch, unknown costs and the organization's caps.
 */
export async function runSeededCase(options: {
  config: Config;
  logger: Logger;
  externalRef: string;
  runner: AgentRunner;
  costPolicy: RunCostPolicy;
  content?: string;
}): Promise<CaseRunResult> {
  const { config, logger, externalRef, runner, costPolicy } = options;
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

    const auth = createAuth({
      db,
      secret: config.auth.secret,
      appBaseUrl: config.auth.appBaseUrl,
    });
    const runtime = createAgentRuntime({
      db,
      logger,
      runner,
      members: auth.port,
      ...costPolicy,
      heartbeatIntervalMs: config.runs.heartbeatIntervalMs,
      staleAfterMs: config.runs.staleAfterMs,
    });
    const session = await runtime.sessions.getOrCreateSession(
      found.organizationId,
      found.id,
      principal.userId,
    );
    const startedAt = performance.now();
    const handle = await runtime.runs.startRun(principal, {
      sessionId: session.id,
      content: options.content ?? `Investigate case ${externalRef}`,
      clientMsgId: randomUUID(),
      requestId: `script-${randomUUID().slice(0, 8)}`,
    });
    const summary = await handle.done;
    const durationMs = performance.now() - startedAt;

    const rows = await db
      .select({ seq: events.seq, type: events.type, payload: events.payload })
      .from(events)
      .where(and(eq(events.sessionId, session.id), eq(events.runId, summary.id)))
      .orderBy(asc(events.seq));
    return { summary, durationMs, events: rows };
  } finally {
    await database.close();
  }
}

export function printEvents(result: CaseRunResult): void {
  for (const row of result.events) {
    const payload = JSON.stringify(row.payload);
    process.stdout.write(
      `${String(row.seq).padStart(3)}  ${row.type.padEnd(17)} ${payload.slice(0, 110)}\n`,
    );
  }
}
