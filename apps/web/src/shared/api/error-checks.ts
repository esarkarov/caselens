export type Unavailability = 'reported' | 'unconfirmed';

export type ApiErrorClassification = Readonly<
  | { kind: 'contract_broken' }
  | { kind: 'aborted' }
  | { kind: 'unreachable' }
  | { kind: 'rate_limited'; retryAfterSeconds: number | null }
  | { kind: 'unavailable'; unavailability: Unavailability }
  | { kind: 'server_error' }
  | { kind: 'invalid' }
  | { kind: 'unauthenticated' }
  | { kind: 'not_verified' }
  | { kind: 'action_denied'; reason: string | null }
  | { kind: 'forbidden' }
  | { kind: 'not_found' }
  | { kind: 'conflict' }
  | { kind: 'unexpected_status'; status: number }
>;

const NOT_VERIFIED_MESSAGE = 'The request could not be verified. Reload the page and try again.';
const DENIAL_PREFIX = 'The action was denied: ';
const FINAL_STATUSES: ReadonlySet<number | null> = new Set([400, 403, 404]);
const GATEWAY_STATUSES: ReadonlySet<number | null> = new Set([502, 503, 504]);

export function classifyApiError(error: unknown): ApiErrorClassification {
  if (isContractBroken(error)) return { kind: 'contract_broken' };
  if (isAborted(error)) return { kind: 'aborted' };

  const status = getStatus(error);
  if (status === null) return { kind: 'unreachable' };
  if (isRateLimited(error)) {
    return { kind: 'rate_limited', retryAfterSeconds: getRetryAfterSeconds(error) };
  }

  const unavailability = getUnavailability(error);
  if (unavailability !== null) return { kind: 'unavailable', unavailability };
  if (status >= 500) return { kind: 'server_error' };

  switch (status) {
    case 400:
      return { kind: 'invalid' };
    case 401:
      return { kind: 'unauthenticated' };
    case 403:
      return classifyForbidden(error);
    case 404:
      return { kind: 'not_found' };
    case 409:
      return { kind: 'conflict' };
    default:
      return { kind: 'unexpected_status', status };
  }
}

function classifyForbidden(error: unknown): ApiErrorClassification {
  if (isRequestNotVerified(error)) return { kind: 'not_verified' };
  if (getCode(error) === 'action_denied') {
    return { kind: 'action_denied', reason: getDenialReason(error) };
  }
  return { kind: 'forbidden' };
}

export function isContractBroken(error: unknown): boolean {
  return error instanceof Error && error.name === 'ApiContractError';
}

export function isUnauthenticated(error: unknown): boolean {
  return getStatus(error) === 401;
}

export function isForbidden(error: unknown): boolean {
  return getStatus(error) === 403;
}

export function isRequestNotVerified(error: unknown): boolean {
  return (
    isForbidden(error) &&
    getCode(error) === 'forbidden' &&
    getServerMessage(error) === NOT_VERIFIED_MESSAGE
  );
}

export function isRateLimited(error: unknown): boolean {
  return getStatus(error) === 429;
}

export function isFinalAnswer(error: unknown): boolean {
  return FINAL_STATUSES.has(getStatus(error));
}

export function canKeepContent(error: unknown): boolean {
  return !isFinalAnswer(error) && !isUnauthenticated(error);
}

export function getUnavailability(error: unknown): Unavailability | null {
  const status = getStatus(error);
  if (!GATEWAY_STATUSES.has(status)) return null;

  const code = getCode(error);
  if (code === null) return 'unconfirmed';
  return status === 503 && code === 'service_unavailable' ? 'reported' : null;
}

export function getDenialReason(error: unknown): string | null {
  const message = getServerMessage(error);
  if (message?.startsWith(DENIAL_PREFIX) !== true) return null;
  return message.slice(DENIAL_PREFIX.length);
}

function isAborted(error: unknown): boolean {
  return getProperty(error, 'name') === 'AbortError';
}

function getStatus(error: unknown): number | null {
  const status = getErrorProperty(error, 'status');
  return typeof status === 'number' ? status : null;
}

function getCode(error: unknown): string | null {
  const code = getErrorProperty(error, 'code');
  return typeof code === 'string' ? code : null;
}

function getRetryAfterSeconds(error: unknown): number | null {
  const seconds = getErrorProperty(error, 'retryAfterSeconds');
  return typeof seconds === 'number' ? seconds : null;
}

function getServerMessage(error: unknown): string | null {
  const serverError = getProperty(getErrorProperty(error, 'body'), 'error');
  const message = getProperty(serverError, 'message');
  return typeof message === 'string' ? message : null;
}

function getErrorProperty(error: unknown, name: string): unknown {
  return error instanceof Error ? getProperty(error, name) : undefined;
}

function getProperty(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Reflect.get(value, name) as unknown;
}
