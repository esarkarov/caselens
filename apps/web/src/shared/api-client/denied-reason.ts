import { ErrorEnvelope } from '@caselens/contracts';

const DENIAL_PREFIX = 'The action was denied: ';

/** The reason in the body of a `403 action_denied`, unchecked: the caller accepts only known ones. */
export function deniedReasonOf(body: unknown): string | null {
  const envelope = ErrorEnvelope.safeParse(body);
  if (!envelope.success) return null;
  const { message } = envelope.data.error;
  return message.startsWith(DENIAL_PREFIX) ? message.slice(DENIAL_PREFIX.length) : null;
}
