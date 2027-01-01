import { describe, expect, it } from 'vitest';

import { describeUnsentChanges } from './explain-unsent-changes';

const NONE = { reply: 0, note: 0, form: 0 };

describe('describeUnsentChanges', () => {
  it.each([
    [{ ...NONE, reply: 1 }, 'the reply'],
    [{ ...NONE, note: 1 }, 'the note'],
    [{ ...NONE, form: 1 }, 'the form'],
    [{ ...NONE, reply: 2 }, 'the replies'],
    [{ ...NONE, reply: 1, form: 1 }, 'the reply and the form'],
    [{ ...NONE, note: 2, form: 3 }, 'the notes and the forms'],
    [{ reply: 1, note: 1, form: 1 }, 'the reply, the note and the form'],
  ])('names only what has changes: %o', (changes, named) => {
    expect(describeUnsentChanges(changes)).toBe(`Your changes to ${named} may be replaced.`);
  });
});
