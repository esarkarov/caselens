import { z } from 'zod';

export const ErrorCode = z.enum([
  'bad_request',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'too_many_requests',
  'validation_failed',
  'internal_error',
  'service_unavailable',
  'action_denied',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ErrorIssue = z.object({
  path: z.string(),
  message: z.string(),
});
export type ErrorIssue = z.infer<typeof ErrorIssue>;

/** Why a refusal happened, where a client words it differently. */
export const ErrorReason = z.enum(['prices_not_set', 'other_runs_active']);
export type ErrorReason = z.infer<typeof ErrorReason>;

export const ErrorEnvelope = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    requestId: z.string(),
    issues: z.array(ErrorIssue).optional(),
    /** A reason this client does not know is read as absent, so the rest of the error still counts. */
    reason: ErrorReason.optional().catch(undefined),
  }),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelope>;
