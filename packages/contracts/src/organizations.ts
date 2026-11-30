import { z } from 'zod';

import { OrganizationId } from './ids';

export const OrganizationSettings = z.object({
  runMaxSteps: z.number().int().positive(),
  runMaxToolCalls: z.number().int().positive(),
  runMaxOutputTokens: z.number().int().positive(),
  runTimeoutMs: z.number().int().positive(),
  repairAttempts: z.number().int().min(0),
  retentionDays: z.number().int().positive(),
});
export type OrganizationSettings = z.infer<typeof OrganizationSettings>;

export const DEFAULT_ORGANIZATION_SETTINGS: Readonly<OrganizationSettings> = Object.freeze({
  runMaxSteps: 12,
  runMaxToolCalls: 20,
  runMaxOutputTokens: 8000,
  runTimeoutMs: 120_000,
  repairAttempts: 2,
  retentionDays: 30,
});

export const Organization = z.object({
  id: OrganizationId,
  name: z.string(),
  slug: z.string(),
});
export type Organization = z.infer<typeof Organization>;
