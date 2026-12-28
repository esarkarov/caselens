import type { SurfaceOrigin } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { awaitingUserWord } from './awaiting-user-word';

describe('awaitingUserWord', () => {
  it.each<[SurfaceOrigin | null, string]>([
    ['agent', 'Ready for you to review'],
    ['template_model_off', 'Finished without the AI model'],
    ['template_view_failed', 'Finished'],
    ['unknown', 'Finished'],
    [null, 'Finished'],
  ])('names a run whose view is from %s', (origin, word) => {
    expect(awaitingUserWord(origin)).toBe(word);
  });
});
