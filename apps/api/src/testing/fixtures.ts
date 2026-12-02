import { newId } from '@caselens/contracts';
import { policyClauses, policyVersions } from '@caselens/db';

import { createCasesService } from '../features/cases';
import { createDatasetsService } from '../features/datasets';
import { createEventsService } from '../features/events';
import { createOrganizationsService } from '../features/organizations';
import { createPolicyService } from '../features/policy';
import { createSessionsService } from '../features/sessions';
import type { Harness } from './integration';

export function createServices(harness: Harness) {
  const { db } = harness.database;
  const cases = createCasesService(db);
  const sessions = createSessionsService(db, { cases });
  return {
    cases,
    sessions,
    events: createEventsService(db, { sessions }),
    datasets: createDatasetsService(db, { sessions, cases }),
    policy: createPolicyService(db),
    organizations: createOrganizationsService(db),
  };
}

export async function insertActivePolicy(
  harness: Harness,
  organizationId: string,
): Promise<string> {
  const id = newId('policyVersion');
  await harness.database.db.insert(policyVersions).values({
    id,
    organizationId,
    version: 1,
    status: 'active',
    limits: {
      refundApprovalLimitMinor: { tier1: 5_000, tier2: 50_000, manager: 500_000, admin: 0 },
    },
  });
  await harness.database.db.insert(policyClauses).values({
    id: newId('policyClause'),
    organizationId,
    policyVersionId: id,
    clauseKey: 'LD-1',
    title: 'Late delivery refund',
    text: 'Synthetic clause text.',
    appliesTo: ['late_delivery'],
  });
  return id;
}
