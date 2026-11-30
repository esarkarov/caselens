import { z } from 'zod';

import { PolicyClauseId, PolicyVersionId } from './ids';

export const PolicyStatus = z.enum(['draft', 'active', 'retired']);
export type PolicyStatus = z.infer<typeof PolicyStatus>;

export const MinorAmount = z.number().int().min(0);

export const RoleLimits = z.object({
  tier1: MinorAmount,
  tier2: MinorAmount,
  manager: MinorAmount,
  admin: MinorAmount,
});
export type RoleLimits = z.infer<typeof RoleLimits>;

export const PolicyLimits = z.object({
  refundApprovalLimitMinor: RoleLimits,
});
export type PolicyLimits = z.infer<typeof PolicyLimits>;

export const PolicyClause = z.object({
  id: PolicyClauseId,
  clauseKey: z.string(),
  title: z.string(),
  text: z.string(),
  appliesTo: z.array(z.string()),
});
export type PolicyClause = z.infer<typeof PolicyClause>;

export const PolicyVersionSummary = z.object({
  id: PolicyVersionId,
  version: z.number().int().positive(),
  status: PolicyStatus,
  limits: PolicyLimits,
  createdAt: z.iso.datetime(),
});
export type PolicyVersionSummary = z.infer<typeof PolicyVersionSummary>;

export const PolicyVersionDetail = PolicyVersionSummary.extend({
  clauses: z.array(PolicyClause),
});
export type PolicyVersionDetail = z.infer<typeof PolicyVersionDetail>;

export const ListPoliciesResponse = z.object({ items: z.array(PolicyVersionSummary) });
export type ListPoliciesResponse = z.infer<typeof ListPoliciesResponse>;

export const PolicyVersionParams = z.object({ versionId: PolicyVersionId });
export type PolicyVersionParams = z.infer<typeof PolicyVersionParams>;
