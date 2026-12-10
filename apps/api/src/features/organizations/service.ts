import { DEFAULT_ORGANIZATION_SETTINGS, type OrganizationSettings } from '@caselens/contracts';
import type { Database } from '@caselens/db';

import { createOrganizationsRepository } from './repository';

const DEFAULT_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

export function createOrganizationsService(db: Database) {
  const repository = createOrganizationsRepository(db);

  return {
    async getSlug(organizationId: string): Promise<string | null> {
      return (await repository.findSlug(organizationId)) ?? null;
    },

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

    /** How long an approval request stays open; not part of the settings contract. */
    async getApprovalTtlMs(organizationId: string): Promise<number> {
      return (
        (await repository.findSettings(organizationId))?.approvalTtlMs ?? DEFAULT_APPROVAL_TTL_MS
      );
    },
  };
}

export type OrganizationsService = ReturnType<typeof createOrganizationsService>;
