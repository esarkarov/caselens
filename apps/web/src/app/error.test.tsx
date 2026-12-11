import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import ErrorPage from './error';

const thrown = () => {
  const error = new Error('relation "actions" does not exist at /srv/api/service.ts:42');
  return Object.assign(error, { digest: 'digest-shown-nowhere' });
};

describe('ErrorPage', () => {
  it('shows generic text only, whatever was thrown', () => {
    const error = thrown();
    render(<ErrorPage error={error} retry={vi.fn()} />);

    const page = screen.getByRole('main').textContent;
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Something went wrong');
    expect(page).not.toContain('relation');
    expect(page).not.toContain('/srv/api');
    expect(page).not.toContain('digest-shown-nowhere');
    expect(page).not.toContain(String(error.stack).split('\n')[1]?.trim() ?? 'unreachable');
  });

  it('retries with the keyboard and links home', async () => {
    const retry = vi.fn();
    render(<ErrorPage error={{ issues: [{ path: 'body' }] }} retry={retry} />);
    const user = userEvent.setup();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('main')).not.toHaveTextContent('body');
  });
});
