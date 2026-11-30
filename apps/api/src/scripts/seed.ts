import { newId } from '@caselens/contracts';
import { and, cases, eq, policyClauses, policyVersions, type Database } from '@caselens/db';
import { ORGANIZATIONS, type FixtureOrganization } from '@caselens/fixtures';
import type { Logger } from 'pino';

import type { AuthAdmin } from '../platform/auth';

export interface SeedOptions {
  db: Database;
  admin: AuthAdmin;
  password: string;
  logger: Logger;
  organizations?: readonly FixtureOrganization[];
}

export interface SeededOrganization {
  slug: string;
  organizationId: string;
  userIds: Readonly<Record<string, string>>;
}

async function seedOrganization(
  { db, admin, password }: SeedOptions,
  fixture: FixtureOrganization,
): Promise<SeededOrganization> {
  const userIds: Record<string, string> = {};
  for (const user of fixture.users) {
    userIds[user.key] = await admin.ensureUser({ email: user.email, password, name: user.name });
  }
  const creatorUserId = userIds[fixture.creatorKey];
  if (creatorUserId === undefined) throw new Error(`Unknown creator ${fixture.creatorKey}`);
  const organizationId = await admin.ensureOrganization({
    slug: fixture.slug,
    name: fixture.name,
    creatorUserId,
  });
  for (const user of fixture.users) {
    const userId = userIds[user.key];
    if (userId === undefined || user.key === fixture.creatorKey) continue;
    await admin.ensureMember({ organizationId, userId, role: user.role });
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(cases)
      .values(
        fixture.cases.map((fixtureCase) => ({
          id: newId('case'),
          organizationId,
          externalRef: fixtureCase.externalRef,
          type: fixtureCase.type,
          status: fixtureCase.status,
          assigneeUserId:
            fixtureCase.assigneeKey === null ? null : (userIds[fixtureCase.assigneeKey] ?? null),
          orderRef: fixtureCase.orderRef,
          customerRef: fixtureCase.customerRef,
          subject: fixtureCase.subject,
        })),
      )
      .onConflictDoNothing({ target: [cases.organizationId, cases.externalRef] });

    await tx
      .insert(policyVersions)
      .values({
        id: newId('policyVersion'),
        organizationId,
        version: fixture.policy.version,
        status: 'active',
        limits: fixture.policy.limits,
      })
      .onConflictDoNothing({ target: [policyVersions.organizationId, policyVersions.version] });
    const [version] = await tx
      .select({ id: policyVersions.id })
      .from(policyVersions)
      .where(
        and(
          eq(policyVersions.organizationId, organizationId),
          eq(policyVersions.version, fixture.policy.version),
        ),
      );
    if (!version) throw new Error(`Policy version missing for ${fixture.slug}`);

    await tx
      .insert(policyClauses)
      .values(
        fixture.policy.clauses.map((clause) => ({
          id: newId('policyClause'),
          organizationId,
          policyVersionId: version.id,
          clauseKey: clause.clauseKey,
          title: clause.title,
          text: clause.text,
          appliesTo: [...clause.appliesTo],
        })),
      )
      .onConflictDoNothing({ target: [policyClauses.policyVersionId, policyClauses.clauseKey] });
  });

  return { slug: fixture.slug, organizationId, userIds };
}

export async function seedFixtures(options: SeedOptions): Promise<SeededOrganization[]> {
  const seeded: SeededOrganization[] = [];
  for (const fixture of options.organizations ?? ORGANIZATIONS) {
    const result = await seedOrganization(options, fixture);
    options.logger.info(
      { slug: result.slug, organizationId: result.organizationId },
      'seeded organization',
    );
    seeded.push(result);
  }
  return seeded;
}
