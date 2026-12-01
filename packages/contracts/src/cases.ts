import { z } from 'zod';

import { CaseId, UserId } from './ids';
import { PageQuery, pageOf } from './pagination';

export const CaseType = z.enum([
  'late_delivery',
  'damaged_item',
  'account_access',
  'missing_information',
  'conflicting_events',
]);
export type CaseType = z.infer<typeof CaseType>;

export const CaseStatus = z.enum(['open', 'pending', 'resolved', 'closed']);
export type CaseStatus = z.infer<typeof CaseStatus>;

export const Case = z.object({
  id: CaseId,
  externalRef: z.string(),
  type: CaseType,
  status: CaseStatus,
  assigneeUserId: UserId.nullable(),
  orderRef: z.string().nullable(),
  customerRef: z.string(),
  subject: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Case = z.infer<typeof Case>;

export const ListCasesQuery = PageQuery.extend({
  status: CaseStatus.optional(),
  type: CaseType.optional(),
  assignee: UserId.optional(),
});
export type ListCasesQuery = z.infer<typeof ListCasesQuery>;

export const ListCasesResponse = pageOf(Case);
export type ListCasesResponse = z.infer<typeof ListCasesResponse>;

export const CaseParams = z.object({ caseId: CaseId });
export type CaseParams = z.infer<typeof CaseParams>;

export const CaseSummary = Case.pick({
  id: true,
  externalRef: true,
  type: true,
  status: true,
  subject: true,
  customerRef: true,
  orderRef: true,
});
export type CaseSummary = z.infer<typeof CaseSummary>;
