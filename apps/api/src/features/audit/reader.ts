import {
  OrganizationId,
  type AuditEntry,
  type ListAuditQuery,
  type ListAuditResponse,
  type PageQuery,
  type Principal,
} from '@caselens/contracts';
import type { Database } from '@caselens/db';
import { z } from 'zod';

import { shownMemberName } from '../../platform/member-name';
import { forbidden, validationFailed } from '../../platform/errors';
import { decodeCursor, encodeCursor } from '../../platform/http';
import type { SessionsService } from '../sessions';
import { readableDetails } from './details';
import { selectAuditEntries, type AuditListFilter, type StoredAuditEntry } from './repository';

const AuditCursor = z.strictObject({
  organizationId: OrganizationId,
  createdAt: z.iso.datetime(),
  id: z.string().min(1),
});

const OFFER_SUBJECT = 'action_offer';
const WITHHELD_SUBJECT = 'withheld';

/** `case`: the reader may see cases. `metadata`: an admin, who never sees case content. */
type Detail = 'case' | 'metadata';

function toEntry({ row, actorName, caseId }: StoredAuditEntry, detail: Detail): AuditEntry {
  // The subject of a refused offer is its surface and element id, which the model chose.
  const withheld = detail === 'metadata' && row.subjectType === OFFER_SUBJECT;
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    type: row.type,
    actor:
      row.actorUserId === null
        ? null
        : { userId: row.actorUserId, name: shownMemberName(actorName ?? '') },
    subjectType: row.subjectType,
    subjectId: withheld ? WITHHELD_SUBJECT : row.subjectId,
    sessionId: row.sessionId,
    caseId,
    requestId: row.requestId,
    details: detail === 'case' ? readableDetails(row.type, row.details) : {},
  };
}

/** A cursor is good only in the organization it was given to (ADR 0007). */
function decodePosition(organizationId: string, cursor: string | undefined) {
  if (cursor === undefined) return undefined;
  const position = decodeCursor(AuditCursor, cursor);
  if (position.organizationId !== organizationId) {
    throw validationFailed('Invalid request query', [
      { path: '/cursor', message: 'Invalid cursor' },
    ]);
  }
  return { createdAt: new Date(position.createdAt), id: position.id };
}

/** The read side of the audit log. The readers are decision 3 of the owner's Phase 6 decisions. */
export function createAuditReader(
  db: Database,
  { sessions }: { sessions: Pick<SessionsService, 'getVisibleSession'> },
) {
  const page = async (
    organizationId: string,
    { cursor, limit }: PageQuery,
    filter: Omit<AuditListFilter, 'after' | 'limit'>,
    detail: Detail,
  ): Promise<ListAuditResponse> => {
    const rows = await selectAuditEntries(db, organizationId, {
      ...filter,
      after: decodePosition(organizationId, cursor),
      limit: limit + 1,
    });
    const shown = rows.slice(0, limit);
    const last = shown.at(-1)?.row;
    const nextCursor =
      rows.length > limit && last
        ? encodeCursor({ organizationId, createdAt: last.createdAt.toISOString(), id: last.id })
        : null;
    return { items: shown.map((row) => toEntry(row, detail)), nextCursor };
  };

  return {
    async listForSession(
      principal: Principal,
      sessionId: string,
      query: PageQuery,
    ): Promise<ListAuditResponse> {
      const session = await sessions.getVisibleSession(principal, sessionId);
      return page(principal.organizationId, query, { sessionId: session.id }, 'case');
    },

    async listForOrganization(
      principal: Principal,
      query: ListAuditQuery,
    ): Promise<ListAuditResponse> {
      if (principal.role !== 'manager' && principal.role !== 'admin') throw forbidden();
      return page(
        principal.organizationId,
        query,
        {
          type: query.type,
          actorUserId: query.actor,
          sessionId: query.sessionId,
          from: query.from === undefined ? undefined : new Date(query.from),
          to: query.to === undefined ? undefined : new Date(query.to),
        },
        principal.role === 'admin' ? 'metadata' : 'case',
      );
    },
  };
}

export type AuditReader = ReturnType<typeof createAuditReader>;
