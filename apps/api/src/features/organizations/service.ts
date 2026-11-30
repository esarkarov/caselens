import { DEFAULT_ORGANIZATION_SETTINGS, type OrganizationSettings } from '@caselens/contracts';
import type { Database } from '@caselens/db';

import { createOrganizationsRepository } from './repository';

export function createOrganizationsService(db: Database) {
  const repository = createOrganizationsRepository(db);

  return {
    async getSettings(organizationId: string): Promise<OrganizationSettings> {
      const row = await repository.findSettings(organizationId);
      if (!row) return { ...DEFAULT_ORGANIZATION_SETTINGS };
      return {
        runMaxSteps: row.runMaxSteps,
        runMaxToolCalls: row.runMaxToolCalls,
        runMaxOutputTokens: row.runMaxOutputTokens,
        runTimeoutMs: row.runTimeoutMs,
        repairAttempts: row.repairAttempts,
        retentionDays: row.retentionDays,
      };
    },
  };
}

export type OrganizationsService = ReturnType<typeof createOrganizationsService>;
