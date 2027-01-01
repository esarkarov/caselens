import { DEFAULT_ORGANIZATION_SETTINGS, type OrganizationSettings } from '@caselens/contracts';
import { RUN_CAP_DEFAULTS, type Database, type Executor } from '@caselens/db';

import { createOrganizationsRepository } from './repository';

const DEFAULT_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

export interface RunCaps {
  readonly dailyRunCap: number;
  readonly monthlySpendCeilingMicros: number;
}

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

    /** The run caps; not part of the settings contract, and no route changes them. */
    async getRunCaps(organizationId: string, executor?: Executor): Promise<RunCaps> {
      const row = await repository.findSettings(organizationId, executor);
      return {
        dailyRunCap: row?.dailyRunCap ?? RUN_CAP_DEFAULTS.dailyRunCap,
        monthlySpendCeilingMicros:
          row?.monthlySpendCeilingMicros ?? RUN_CAP_DEFAULTS.monthlySpendCeilingMicros,
      };
    },

    /** The input tokens one attempt of a run may use; not part of the settings contract. */
    async getRunMaxInputTokens(organizationId: string): Promise<number> {
      return (
        (await repository.findSettings(organizationId))?.runMaxInputTokens ??
        RUN_CAP_DEFAULTS.runMaxInputTokens
      );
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
