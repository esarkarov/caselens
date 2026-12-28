import { newId } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { sessionActionsQuery, sessionKeys, sessionQuery } from './session-queries';

const caseId = newId('case');
const sessionId = newId('session');

describe('the session reads', () => {
  it('keep the values of their keys', () => {
    const datasetId = newId('dataset');

    expect(sessionQuery(caseId).queryKey).toEqual(['workspace', 'session', caseId]);
    expect(sessionActionsQuery(sessionId).queryKey).toEqual(['workspace', 'actions', sessionId]);
    expect(sessionKeys.datasetPage(sessionId, datasetId, null, 10)).toEqual([
      'workspace',
      'dataset',
      sessionId,
      datasetId,
      null,
      10,
    ]);
  });

  it('never read the session of a case again, and leave the actions at the default', () => {
    expect(sessionQuery(caseId).staleTime).toBe(Infinity);
    expect(sessionActionsQuery(sessionId).staleTime).toBeUndefined();
  });
});
