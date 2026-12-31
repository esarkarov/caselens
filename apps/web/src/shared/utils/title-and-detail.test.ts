import { describe, expect, it } from 'vitest';

import { titleAndDetail } from './title-and-detail';

describe('titleAndDetail', () => {
  it.each([
    [
      'Approved. The server ran the action. Refund 57.00 USD on order ORD-1',
      'Approved.',
      'The server ran the action. Refund 57.00 USD on order ORD-1',
    ],
    ['Done: Refund 6.00 USD on order ORD-1.', 'Done:', 'Refund 6.00 USD on order ORD-1.'],
    ['Not done: the case is closed.', 'Not done:', 'the case is closed.'],
  ])('puts the label of %j on a line of its own', (text, title, detail) => {
    expect(titleAndDetail(text)).toEqual({ title, detail });
  });

  it.each(['The cases could not be loaded.', 'Refund 6.00 USD', ''])(
    'keeps the single sentence %j whole',
    (text) => {
      expect(titleAndDetail(text)).toEqual({ title: text });
    },
  );
});
