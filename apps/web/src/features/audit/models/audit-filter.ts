/** What `GET /audit` filters by; an absent key does not filter. */
export interface AuditFilter {
  readonly type?: string;
  readonly actor?: string;
  readonly sessionId?: string;
  readonly from?: string;
  readonly to?: string;
}
