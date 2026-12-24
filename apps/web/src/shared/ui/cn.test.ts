import { describe, expect, it } from 'vitest';

import { cn } from './cn';

const SIZES = [
  'amount',
  'action',
  'page-title',
  'case-title',
  'view-heading',
  'queue-subject',
  'lead',
  'passage-heading',
  'body',
  'side-pane',
  'label',
  'detail',
] as const;

const COLOURS = ['ink', 'ink2', 'muted', 'accent', 'onacc', 'markink', 'bad', 'ok'] as const;

describe('cn', () => {
  it('joins conditional classes', () => {
    expect(cn('a', false, null, undefined, 'b')).toBe('a b');
  });

  it.each(SIZES)('keeps a text colour beside the custom size text-%s, in either order', (size) => {
    for (const colour of COLOURS) {
      expect(cn(`text-${size}`, `text-${colour}`)).toBe(`text-${size} text-${colour}`);
      expect(cn(`text-${colour}`, `text-${size}`)).toBe(`text-${colour} text-${size}`);
    }
  });

  it('lets a later custom size replace an earlier one', () => {
    expect(cn('text-body text-ink', 'text-label')).toBe('text-ink text-label');
  });

  it('lets a later token colour replace an earlier one', () => {
    expect(cn('text-body text-ink', 'text-bad')).toBe('text-body text-bad');
    expect(cn('bg-sheet', 'bg-pane')).toBe('bg-pane');
    expect(cn('border-field', 'border-bad')).toBe('border-bad');
    expect(cn('outline-focus', 'outline-accent')).toBe('outline-accent');
  });

  it('knows the radii and shadows', () => {
    expect(cn('rounded-control', 'rounded-dialog')).toBe('rounded-dialog');
    expect(cn('shadow-dialog', 'shadow-drawer')).toBe('shadow-drawer');
  });
});
