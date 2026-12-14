/**
 * The past of a closed case for journey 5. The real services write it while the case is open and
 * assigned to the tier 1 agent; then the case is closed and given back to its own assignee.
 */
import { randomUUID } from 'node:crypto';

import { createFakeRunner } from '@caselens/agent';
import type { Principal, Role } from '@caselens/contracts';
import { and, cases, createDatabase, eq, member, sql } from '@caselens/db';
import type { Logger } from 'pino';

import { createAuth } from '../platform/auth';
import type { Config } from '../platform/config';
import { createAgentRuntime } from '../runtime';

const CLOSED_CASE = 'HG-1006';

export async function seedClosedCaseHistory(
  config: Config,
  logger: Logger,
  allowedDatabase: RegExp,
): Promise<void> {
  const database = createDatabase(config.database.url, { maxConnections: 4 });
  try {
    const { db } = database;
    const { rows } = await db.execute<{ name: string }>(sql`select current_database() as name`);
    const name = rows[0]?.name ?? '';
    if (!allowedDatabase.test(name)) {
      throw new Error(`History refused: the connection is to the database ${name}`);
    }

    const [found] = await db.select().from(cases).where(eq(cases.externalRef, CLOSED_CASE));
    if (found?.status !== 'closed') throw new Error(`${CLOSED_CASE} is not a seeded closed case`);
    const { organizationId } = found;
    const principal = async (role: Role): Promise<Principal> => {
      const [person] = await db
        .select({ userId: member.userId })
        .from(member)
        .where(and(eq(member.organizationId, organizationId), eq(member.role, role)));
      if (!person) throw new Error(`No ${role} member was seeded`);
      return { userId: person.userId, organizationId, role };
    };
    const requester = await principal('tier1');
    const approver = await principal('tier2');
    const setCase = async (values: Pick<typeof found, 'status' | 'assigneeUserId'>) => {
      await db
        .update(cases)
        .set(values)
        .where(and(eq(cases.organizationId, organizationId), eq(cases.id, found.id)));
    };

    const auth = createAuth({ db, secret: config.auth.secret, appBaseUrl: config.auth.appBaseUrl });
    const { sessions, runs, surfaces, actions } = createAgentRuntime({
      db,
      logger,
      runner: createFakeRunner({ scenario: 'propose-full-refund' }),
      members: auth.port,
      heartbeatIntervalMs: config.runs.heartbeatIntervalMs,
      staleAfterMs: config.runs.staleAfterMs,
    });

    await setCase({ status: 'open', assigneeUserId: requester.userId });
    const session = await sessions.openForCase(requester, found.id);
    const run = await runs.startRun(requester, {
      sessionId: session.id,
      content: 'The chairs came three weeks late. Can we refund them?',
      clientMsgId: randomUUID(),
      requestId: randomUUID(),
    });
    await run.done;

    const surface = await surfaces.getCurrent(organizationId, session.id);
    const { offers } = await actions.listSessionActions(requester, session.id);
    const offer = offers.find(({ actionId }) => actionId === 'issueRefund');
    if (!surface || !offer) throw new Error('The agent proposed no refund');
    const requested = await actions.requestAction(
      requester,
      session.id,
      {
        idempotencyKey: randomUUID(),
        surfaceId: surface.surfaceId,
        elementId: offer.elementId,
        args: offer.args,
        surfaceRev: surface.rev,
      },
      randomUUID(),
    );
    const { approval } = requested.action;
    if (!approval) throw new Error('The refund waits for no approval');
    const decided = await actions.decideApproval(
      approver,
      approval.id,
      { decision: 'approve', reason: 'The delay was our carrier’s.' },
      randomUUID(),
    );
    if (decided.action.status !== 'executed') throw new Error('The refund was not executed');

    await setCase({ status: 'closed', assigneeUserId: found.assigneeUserId });
    logger.info({ externalRef: CLOSED_CASE }, 'history of the closed case written');
  } finally {
    await database.close();
  }
}
