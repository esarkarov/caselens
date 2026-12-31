import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';

describe('Button', () => {
  it.each([
    ['primary', ['bg-accent', 'text-onacc', 'hover:bg-accenth']],
    ['outline', ['border-field', 'bg-raise', 'text-ink', 'hover:border-ink']],
    ['quiet', ['border-transparent', 'underline', 'text-ink']],
  ] as const)('draws the %s variant from the tokens', (variant, classes) => {
    render(<Button variant={variant}>Go</Button>);

    const button = screen.getByRole('button', { name: 'Go' });
    for (const name of classes) expect(button).toHaveClass(name);
    expect(button).toHaveClass('rounded-control', 'focus-visible:outline-focus');
    expect(button).toHaveAttribute('type', 'button');
  });

  it('is primary and normal-sized by default, and small on request', () => {
    render(
      <>
        <Button>Normal</Button>
        <Button size="small">Small</Button>
      </>,
    );

    expect(screen.getByRole('button', { name: 'Normal' })).toHaveClass('bg-accent', 'min-h-10.5');
    expect(screen.getByRole('button', { name: 'Small' })).toHaveClass('min-h-8.5', 'text-label');
    expect(screen.getByRole('button', { name: 'Small' })).not.toHaveClass('min-h-10.5');
  });

  it('lets a caller add classes, and its own win a conflict', () => {
    render(<Button className="self-start text-bad">Go</Button>);

    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).toHaveClass('self-start', 'text-bad');
    expect(button).not.toHaveClass('text-onacc');
  });

  it('with a reason, stays focusable, says why it is unavailable and does nothing', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button disabledReason="Type a question to start a run." onClick={onClick}>
        Investigate
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Investigate' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(button).toHaveAccessibleDescription('Type a question to start a run.');
    expect(screen.getByText('Type a question to start a run.')).toBeVisible();
    expect(button).toHaveClass('aria-disabled:bg-ground', 'aria-disabled:text-muted');

    await user.tab();
    expect(button).toHaveFocus();
    await user.click(button);
    await user.keyboard('{Enter}');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('keeps the focus when it becomes unavailable and usable again', () => {
    const { rerender } = render(<Button>Investigate</Button>);
    const button = screen.getByRole('button', { name: 'Investigate' });
    button.focus();

    rerender(<Button disabledReason="A run is in progress.">Investigate</Button>);
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleDescription('A run is in progress.');

    rerender(<Button>Investigate</Button>);
    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute('aria-disabled');
  });

  it('without a reason, is an ordinary button', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Go</Button>);

    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).not.toHaveAttribute('aria-describedby');
    await user.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  describe('while its request runs', () => {
    const button = (pending: boolean, onClick = vi.fn()) => (
      <Button pending={pending} pendingWords="Approving…" onClick={onClick}>
        Approve refund
      </Button>
    );

    it('says so in a word with a spinner, and keeps the focus', () => {
      const { rerender } = render(button(false));
      const element = screen.getByRole('button', { name: 'Approve refund' });
      expect(element.querySelector('svg')).toBeNull();
      element.focus();

      rerender(button(true));

      expect(element).toHaveAccessibleName('Approving…');
      expect(element).toHaveTextContent(/^Approving…$/);
      expect(element).toHaveFocus();
      expect(element).toHaveAttribute('aria-disabled', 'true');
      expect(element).toHaveAttribute('aria-busy', 'true');
      expect(element).not.toBeDisabled();
      const spinner = element.querySelector('svg');
      expect(spinner).toHaveAttribute('aria-hidden', 'true');
      expect(spinner).toHaveClass('motion-safe:animate-spin');
    });

    it('takes no second click, key or form submission', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      const onSubmit = vi.fn();
      render(
        <form onSubmit={onSubmit}>
          <input aria-label="Reason" />
          <Button type="submit" pending pendingWords="Sending…" onClick={onClick}>
            Send
          </Button>
        </form>,
      );

      await user.click(screen.getByRole('button'));
      await user.keyboard('{Enter}');
      await user.type(screen.getByRole('textbox'), 'x{Enter}');

      expect(onClick).not.toHaveBeenCalled();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('keeps room for its other words, so that its width stays', () => {
      const { rerender } = render(button(false));
      const room = () => screen.getByRole('button').querySelector('[data-room-for]');
      expect(room()).toHaveAttribute('data-room-for', 'Approving…');

      rerender(button(true));

      expect(room()).toHaveAttribute('data-room-for', 'Approve refund');
    });
  });

  it('styles a single child such as a link', () => {
    render(
      <Button variant="outline" asChild>
        <a href="/">Home</a>
      </Button>,
    );

    expect(screen.getByRole('link', { name: 'Home' })).toHaveClass('border-field', 'bg-raise');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
