import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Notice, type Tone } from './notice';

describe('Notice', () => {
  it('is an empty, visually hidden live region before any answer', () => {
    render(<Notice label="Result" notice={null} />);

    const region = screen.getByRole('status', { name: 'Result' });
    expect(region).toHaveClass('sr-only');
    expect(region).toBeEmptyDOMElement();
  });

  it.each([
    ['success', 'border-ok', 'lucide-circle-check'],
    ['progress', 'border-field', 'lucide-info'],
    ['problem', 'border-bad', 'lucide-circle-alert'],
  ] as const)(
    'tells a %s notice apart by its border and an icon screen readers do not hear',
    (tone: Tone, border, icon) => {
      render(<Notice label="Result" notice={{ id: 1, tone, text: 'Approved.' }} />);

      const region = screen.getByRole('status', { name: 'Result' });
      expect(region).toHaveClass(border, 'text-ink');
      expect(region).toHaveTextContent(/^Approved\.$/);
      const svg = region.querySelector('svg');
      expect(svg).toHaveClass(icon);
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).not.toHaveAttribute('style');
      expect(region).toHaveFocus();
    },
  );
});
