import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Tone } from '@/shared/models/tone';

import { Notice } from './notice';

describe('Notice', () => {
  it('is an empty, visually hidden live region before any answer', () => {
    render(<Notice label="Result" notice={null} />);

    const region = screen.getByRole('status', { name: 'Result' });
    expect(region).toHaveClass('sr-only');
    expect(region).toBeEmptyDOMElement();
  });

  it.each([
    ['success', 'border-ok', 'lucide-circle-check', /^Success: Approved\.$/],
    ['progress', 'border-field', 'lucide-info', /^Information: Approved\.$/],
    ['warning', 'border-ink', 'lucide-triangle-alert', /^Warning: Result not known\. Approved\.$/],
    ['problem', 'border-bad', 'lucide-octagon-alert', /^Error: Approved\.$/],
  ] as const)(
    'tells a %s notice apart by its border, an icon screen readers do not hear and a word they do',
    (tone: Tone, border, icon, words) => {
      const { container } = render(
        <Notice label="Result" notice={{ id: 1, tone, text: 'Approved.' }} />,
      );

      const region = screen.getByRole('status', { name: 'Result' });
      expect(container.firstElementChild).toHaveClass(border, 'text-ink');
      expect(region).toHaveTextContent(words);
      const svg = container.querySelector('svg');
      expect(svg).toHaveClass(icon);
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).not.toHaveAttribute('style');
      expect(region).toHaveFocus();
    },
  );

  it('is the same live region before and after the first answer, or that would not be heard', () => {
    const { rerender } = render(<Notice label="Result" notice={null} />);
    const before = screen.getByRole('status', { name: 'Result' });

    rerender(<Notice label="Result" notice={{ id: 1, tone: 'success', text: 'Approved.' }} />);

    expect(screen.getByRole('status', { name: 'Result' })).toBe(before);
  });

  it('keeps an order number on one line, and the announced sentence whole over two lines', () => {
    const text = 'Done: Refund 6.00 USD on order ORD-8F3A21.';
    render(<Notice label="Result" notice={{ id: 1, tone: 'success', text }} />);

    const region = screen.getByRole('status', { name: 'Result' });
    expect(region.textContent).toBe(`Success: ${text}`);
    expect(screen.getByText('ORD-8F3A21.')).toHaveClass('whitespace-nowrap');
    expect(screen.getByText('Done')).toHaveClass('block', 'font-bold');
  });

  it('is the same region and keeps the focus from sending to the answer', () => {
    const { rerender } = render(
      <Notice label="Result" notice={{ id: 1, tone: 'sending', text: 'Sending…' }} />,
    );
    const line = screen.getByRole('status', { name: 'Result' });
    expect(line).toHaveTextContent(/^Sending…$/);
    expect(line).toHaveFocus();

    rerender(<Notice label="Result" notice={{ id: 2, tone: 'success', text: 'Approved.' }} />);

    expect(screen.getByRole('status', { name: 'Result' })).toBe(line);
    expect(line).toHaveFocus();
  });
});
