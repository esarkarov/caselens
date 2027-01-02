export function describeWaitingRequests(count: number, isComplete: boolean): string {
  const waiting =
    count === 0
      ? 'No request is waiting for a decision.'
      : count === 1
        ? '1 request is waiting for a decision.'
        : `${String(count)} requests are waiting for a decision.`;
  return isComplete
    ? waiting
    : `${waiting} Only the oldest are listed; the next ones follow as these are decided.`;
}

export function describePastRequests(count: number, isComplete: boolean): string {
  const listed = count === 1 ? '1 request.' : `${String(count)} requests, the oldest first.`;
  return isComplete ? listed : `${listed} Only the oldest are listed.`;
}
