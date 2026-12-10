import { z } from 'zod';

export const ID_PREFIXES = {
  case: 'cas',
  session: 'ses',
  dataset: 'ds',
  policyVersion: 'pol',
  policyClause: 'pcl',
  audit: 'aud',
  run: 'run',
  message: 'msg',
  toolExecution: 'tex',
  actionRecord: 'act',
  approval: 'apr',
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

export function prefixedId(kind: IdKind) {
  return z
    .string()
    .regex(new RegExp(`^${ID_PREFIXES[kind]}_[0-9a-f]{32}$`), `Expected a ${kind} id`);
}

export function newId(kind: IdKind): string {
  return `${ID_PREFIXES[kind]}_${globalThis.crypto.randomUUID().replaceAll('-', '')}`;
}

export const CaseId = prefixedId('case');
export const SessionId = prefixedId('session');
export const DatasetId = prefixedId('dataset');
export const PolicyVersionId = prefixedId('policyVersion');
export const PolicyClauseId = prefixedId('policyClause');
export const AuditId = prefixedId('audit');
export const RunId = prefixedId('run');
export const MessageId = prefixedId('message');
export const ToolExecutionId = prefixedId('toolExecution');
export const ActionRecordId = prefixedId('actionRecord');
export const ApprovalId = prefixedId('approval');

export const UserId = z.string().min(1).max(128);
export const OrganizationId = z.string().min(1).max(128);
