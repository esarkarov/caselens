import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/shared/api-client';

import { RequestProblem } from './request-problem';

const envelope = (code: string) => ({
  error: { code, message: 'Internal detail that must stay hidden', requestId: 'req-visible-no' },
});

describe('RequestProblem', () => {
  it('offers a sign-in link when the session has ended', () => {
    render(<RequestProblem error={new ApiError(401, envelope('unauthenticated'))} />);

    expect(screen.getByRole('alert')).toHaveTextContent('You are signed out. Sign in');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  });

  it.each([
    ['45', 'Reload the page in 45 seconds.'],
    ['3600', 'Reload the page in 60 minutes.'],
    [null, 'Reload the page in a moment.'],
  ])('names a 429 and its wait (Retry-After %s)', (retryAfter, wait) => {
    const seconds = retryAfter === null ? null : Number(retryAfter);
    render(<RequestProblem error={new ApiError(429, envelope('too_many_requests'), seconds)} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      `Too many requests in a short time, so nothing was loaded. ${wait}`,
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('Internal detail');
  });

  it('asks for a reload, not a role, when the API refused the CSRF token', () => {
    const refused = {
      error: {
        code: 'forbidden',
        message: 'The request could not be verified. Reload the page and try again.',
        requestId: 'req-visible-no',
      },
    };
    render(<RequestProblem error={new ApiError(403, refused)} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This page is out of date. Reload the page.',
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('role');
  });

  it.each([
    [400, 'bad_request', 'That page does not exist.'],
    [403, 'forbidden', 'Your role has no access to this.'],
    [404, 'not_found', 'That page does not exist.'],
    [500, 'internal_error', 'Something went wrong. Reload the page to try again.'],
    [503, 'service_unavailable', 'Something went wrong. Reload the page to try again.'],
  ])('explains a %i in plain words', (status, code, text) => {
    render(<RequestProblem error={new ApiError(status, envelope(code))} />);

    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it.each([
    ['a network failure', new TypeError('Failed to fetch')],
    ['a thrown string', 'boom'],
    ['nothing', undefined],
  ])('falls back to a generic message for %s', (_, error) => {
    render(<RequestProblem error={error} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Something went wrong. Reload the page to try again.',
    );
  });

  it.each([
    [401, 'unauthenticated', 'Information', 'lucide-log-in'],
    [403, 'forbidden', 'Information', 'lucide-lock-keyhole'],
    [404, 'not_found', 'Information', 'lucide-file-question-mark'],
    [429, 'too_many_requests', 'Error', 'lucide-octagon-alert'],
    [500, 'internal_error', 'Error', 'lucide-octagon-alert'],
  ])('tells the kind of a %i by an icon and a hidden word', (status, code, word, icon) => {
    const { container } = render(<RequestProblem error={new ApiError(status, envelope(code))} />);

    expect(container.querySelector('svg')).toHaveClass(icon);
    expect(screen.getByText(`${word}:`)).toHaveClass('sr-only');
  });

  it('says that trying again does not change what a role may see', () => {
    render(<RequestProblem error={new ApiError(403, envelope('forbidden'))} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your role has no access to this. An administrator can change your role.',
    );
  });

  describe('for one part of a page', () => {
    const missing = 'The list could not be loaded.';

    it('is a warning while the last answer is still shown', () => {
      const part = (kept: boolean) => (
        <RequestProblem
          error={new ApiError(500, envelope('internal_error'))}
          retry={{ missing, onRetry: vi.fn(), kept }}
        />
      );
      const { rerender } = render(part(false));
      expect(screen.getByText('Error:')).toBeInTheDocument();

      rerender(part(true));

      expect(screen.getByText('Warning:')).toBeInTheDocument();
      expect(screen.queryByText('Error:')).toBeNull();
    });

    it('while it asks again, keeps the button and its focus, and announces a new failure', async () => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      const part = (retrying: boolean) => (
        <RequestProblem
          error={new ApiError(500, envelope('internal_error'))}
          retry={{ missing, onRetry, kept: true, retrying }}
        />
      );
      const { rerender } = render(part(false));
      const first = screen.getByRole('alert');
      const button = screen.getByRole('button', { name: 'Try again' });
      await user.click(button);

      rerender(part(true));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText(missing)).toBeInTheDocument();
      expect(button).toHaveAccessibleName('Trying again…');
      expect(button).toHaveFocus();
      await user.click(button);
      expect(onRetry).toHaveBeenCalledOnce();

      rerender(part(false));
      expect(screen.getByRole('alert')).not.toBe(first);
      expect(button).toHaveAccessibleName('Try again');
      expect(button).toHaveFocus();
    });

    it('gives its focus away when it goes, and takes none from elsewhere', () => {
      function Page({ failed }: Readonly<{ failed: boolean }>) {
        const place = useRef<HTMLDivElement>(null);
        return (
          <>
            <input aria-label="Elsewhere" />
            <div ref={place} tabIndex={-1} data-testid="place">
              {failed ? (
                <RequestProblem
                  error={null}
                  retry={{ missing, onRetry: vi.fn(), focusAfter: place }}
                />
              ) : null}
            </div>
          </>
        );
      }
      const { rerender } = render(<Page failed />);
      screen.getByRole('button').focus();
      rerender(<Page failed={false} />);
      expect(screen.getByTestId('place')).toHaveFocus();

      rerender(<Page failed />);
      screen.getByRole('textbox').focus();
      rerender(<Page failed={false} />);
      expect(screen.getByRole('textbox')).toHaveFocus();
    });

    it('says what is missing and asks again without a reload', () => {
      const onRetry = vi.fn();
      render(
        <RequestProblem
          error={new ApiError(500, envelope('internal_error'))}
          retry={{ missing, onRetry }}
        />,
      );

      expect(screen.getByRole('alert')).toHaveTextContent(missing);
      expect(screen.getByRole('alert')).not.toHaveTextContent(/Reload|Internal detail/);
      screen.getByRole('button', { name: 'Try again' }).click();
      expect(onRetry).toHaveBeenCalledOnce();
    });

    it('names the wait of a 429', () => {
      render(
        <RequestProblem
          error={new ApiError(429, envelope('too_many_requests'), 45)}
          retry={{ missing, onRetry: vi.fn() }}
        />,
      );

      expect(screen.getByRole('alert')).toHaveTextContent(
        `${missing} Too many requests in a short time. Try again in 45 seconds.`,
      );
    });

    it('still sends a signed-out person to the sign-in page', () => {
      render(
        <RequestProblem
          error={new ApiError(401, envelope('unauthenticated'))}
          retry={{ missing, onRetry: vi.fn() }}
        />,
      );

      expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
    });
  });

  it('shows no message, code or request id from the server', () => {
    render(<RequestProblem error={new ApiError(500, envelope('internal_error'))} />);

    const text = screen.getByRole('alert').textContent;
    expect(text).not.toContain('Internal detail');
    expect(text).not.toContain('internal_error');
    expect(text).not.toContain('req-visible-no');
  });
});
