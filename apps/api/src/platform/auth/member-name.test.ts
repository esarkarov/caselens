import { UsageRow } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { MEMBER_NAME_MAX, assertMemberName, shownMemberName } from './member-name';

const row = (name: string) => ({
  userId: 'user-1',
  name,
  day: '2026-12-17',
  runs: 1,
  inputTokens: 0,
  outputTokens: 0,
  costMicros: null,
});

describe('member names', () => {
  it('uses the bound of UsageRow.name', () => {
    expect(UsageRow.safeParse(row('a'.repeat(MEMBER_NAME_MAX))).success).toBe(true);
    expect(UsageRow.safeParse(row('a'.repeat(MEMBER_NAME_MAX + 1))).success).toBe(false);
  });

  it('shows a name within the bound unchanged', () => {
    expect(shownMemberName('Ana Lima')).toBe('Ana Lima');
    expect(shownMemberName('')).toBe('');
    expect(shownMemberName('a'.repeat(MEMBER_NAME_MAX))).toBe('a'.repeat(MEMBER_NAME_MAX));
  });

  it('cuts a longer name to the bound with an ellipsis', () => {
    const shown = shownMemberName('b'.repeat(MEMBER_NAME_MAX + 1));

    expect(shown).toBe(`${'b'.repeat(MEMBER_NAME_MAX - 1)}…`);
    expect(shown).toHaveLength(MEMBER_NAME_MAX);
    expect(UsageRow.safeParse(row(shown)).success).toBe(true);
  });

  it('never splits a character made of two code units', () => {
    const shown = shownMemberName(`${'c'.repeat(MEMBER_NAME_MAX - 2)}😀${'d'.repeat(50)}`);

    expect(shown).toBe(`${'c'.repeat(MEMBER_NAME_MAX - 2)}…`);
    expect(shown.length).toBeLessThanOrEqual(MEMBER_NAME_MAX);
  });

  it('refuses to store a name over the bound', () => {
    expect(() => {
      assertMemberName('e'.repeat(MEMBER_NAME_MAX));
    }).not.toThrow();
    expect(() => {
      assertMemberName('e'.repeat(MEMBER_NAME_MAX + 1));
    }).toThrow(/at most 200/);
  });
});
