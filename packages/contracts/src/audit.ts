import { z } from 'zod';

import { PersonRef } from './actions';
import { AuditId, CaseId, SessionId, UserId } from './ids';
import { PAGE_LIMIT_MAX, PageQuery, pageOf } from './pagination';
import { BoundedJsonObject } from './surface';

const AuditType = z.string().min(1).max(64);

export const ListAuditQuery = z.strictObject({
  ...PageQuery.shape,
  type: AuditType.optional(),
  actor: UserId.optional(),
  sessionId: SessionId.optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
});
export type ListAuditQuery = z.infer<typeof ListAuditQuery>;

export const AuditEntry = z.strictObject({
  id: AuditId,
  createdAt: z.iso.datetime(),
  type: AuditType,
  /** `null` when the system acted. */
  actor: PersonRef.nullable(),
  subjectType: z.string().min(1).max(64),
  subjectId: z.string().min(1).max(200),
  sessionId: SessionId.nullable(),
  caseId: CaseId.nullable(),
  requestId: z.string().min(1).max(128),
  details: BoundedJsonObject,
});
export type AuditEntry = z.infer<typeof AuditEntry>;

const AuditPage = pageOf(AuditEntry);

export const ListAuditResponse = z.strictObject({
  ...AuditPage.shape,
  items: AuditPage.shape.items.max(PAGE_LIMIT_MAX),
});
export type ListAuditResponse = z.infer<typeof ListAuditResponse>;
