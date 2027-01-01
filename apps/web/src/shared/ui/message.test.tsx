import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Message } from './message';

const KINDS = [
  ['success', 'Success', 'lucide-circle-check', 'border-ok', 'border-[1.5px]'],
  ['progress', 'Information', 'lucide-info', 'border-field', 'border-[1.5px]'],
  ['warning', 'Warning', 'lucide-triangle-alert', 'border-ink', 'border-3'],
  ['problem', 'Error', 'lucide-octagon-alert', 'border-bad', 'border-2'],
] as const;

describe('Message', () => {
  it.each(KINDS)(
    'tells %s apart by an icon and a frame, and by a word only for screen readers',
    (tone, word, icon, colour, width) => {
      const { container } = render(
        <Message tone={tone} title="What happened." live={{ role: 'status' }} />,
      );

      expect(screen.getByText(`${word}:`)).toHaveClass('sr-only');
      expect(container.firstElementChild).toHaveClass(colour, width);
      const svg = container.querySelector('svg');
      expect(svg).toHaveClass(icon);
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).not.toHaveAttribute('style');
    },
  );

  it('draws the exclamation mark over the filled octagon, or it could not be seen', () => {
    const { container } = render(<Message tone="problem" title="What happened." />);

    expect(container.querySelector('svg path:last-child')).toHaveAttribute(
      'd',
      expect.stringMatching(/^M12 8v4/),
    );
  });

  it('keeps the icon on the middle of the first line, also beside a higher button', () => {
    const { container } = render(
      <Message
        tone="problem"
        title="What happened."
        action={<button type="button">Try again</button>}
        live={{ role: 'alert' }}
      />,
    );

    const line = container.querySelector('svg')?.parentElement;
    expect(line).toHaveClass('absolute', 'top-0', 'h-lh', 'items-center');
    expect(line?.parentElement).toBe(screen.getByRole('alert').parentElement);
    expect(line?.parentElement).not.toContainElement(screen.getByRole('button'));
  });

  it('announces the kind with the sentence', () => {
    render(<Message tone="problem" title="Not done." live={{ role: 'alert' }} />);

    expect(screen.getByRole('alert')).toHaveTextContent(/^Error: Not done\.$/);
  });

  it('has one bold line, and a second one only for more to say', () => {
    const { rerender } = render(<Message tone="problem" title="The list could not be loaded." />);
    expect(screen.getByText('The list could not be loaded.')).toHaveClass('font-bold');

    rerender(<Message tone="success" title="Approved." detail="The server ran the action." />);

    const title = screen.getByText('Approved');
    expect(title).toHaveClass('font-bold', 'block');
    expect(title.querySelector('.sr-only')).toHaveTextContent('.');
    expect(screen.getByText('The server ran the action.')).not.toHaveClass('font-bold');
  });

  it('is a quiet line without a kind or a frame while something is sent', () => {
    const { container } = render(
      <Message
        tone="sending"
        title="Sending your decision…"
        roomFor="The server ran the action."
        live={{ role: 'status' }}
      />,
    );

    const line = screen.getByRole('status');
    expect(line).toHaveTextContent(/^Sending your decision…$/);
    expect(line).toHaveAttribute('data-room-for', 'The server ran the action.');
    expect(container.firstElementChild).toHaveClass('border-transparent');
    expect(container.querySelector('svg')).toHaveClass('motion-safe:animate-spin');
  });
});
