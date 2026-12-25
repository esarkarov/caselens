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
