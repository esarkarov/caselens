import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Spinner } from './spinner';

describe('Spinner', () => {
  it.each([
    ['small', 'size-3.5'],
    ['normal', 'size-4'],
    ['large', 'size-5'],
  ] as const)('is hidden, and turns only without a wish for less motion: %s', (size, measure) => {
    const { container } = render(<Spinner size={size} />);

    const ring = container.querySelector('svg');
    expect(ring).toHaveClass(measure, 'motion-safe:animate-spin');
    expect(ring).toHaveAttribute('aria-hidden', 'true');
  });
});
