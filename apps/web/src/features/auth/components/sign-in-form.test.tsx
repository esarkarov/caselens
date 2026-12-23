import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SignInForm } from './sign-in-form';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const server: { status: number; retryAfter?: string } = { status: 200 };
const sent: { method: string; path: string; body: string }[] = [];

function show() {
  const client = new QueryClient();
  client.setQueryData(['cases', 'list'], { items: ['someone else'] });
  render(
    <QueryClientProvider client={client}>
      <SignInForm />
    </QueryClientProvider>,
  );
  return { client, user: userEvent.setup() };
}

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Email'), 'manager@harbor.example');
  await user.type(screen.getByLabelText('Password'), 'a-synthetic-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('SignInForm', () => {
  beforeEach(() => {
    push.mockClear();
    sent.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        sent.push({
          method: request.method,
          path: new URL(request.url).pathname,
          body: await request.text(),
        });
        return new Response(JSON.stringify({ code: 'INVALID_EMAIL_OR_PASSWORD' }), {
          status: server.status,
          headers: {
            'content-type': 'application/json',
            ...(server.retryAfter === undefined ? {} : { 'retry-after': server.retryAfter }),
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete server.retryAfter;
  });

  it('names the wait of a 429 with the same words for any email, and signs nobody in', async () => {
    server.status = 429;
    server.retryAfter = '60';
    const { user } = show();

    await signIn(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Too many sign-in attempts. Nothing was checked. Try again in 1 minute.',
    );
    const shown = alert.textContent;
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'nobody-at-all@harbor.example');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(shown);
    expect(push).not.toHaveBeenCalled();
  });

  it('signs in through the API, drops cached data and opens the case list', async () => {
    server.status = 200;
    const { client, user } = show();

    await signIn(user);

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith('/cases');
    });
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/v1/auth/sign-in/email',
        body: JSON.stringify({
          email: 'manager@harbor.example',
          password: 'a-synthetic-password',
        }),
      },
    ]);
    expect(client.getQueryData(['cases', 'list'])).toBeUndefined();
  });

  it.each([
    [401, 'The email or password is incorrect.'],
    [500, 'Sign-in failed. Try again.'],
  ])('explains a %i without leaving the page', async (status, message) => {
    server.status = status;
    const { user } = show();

    await signIn(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(push).not.toHaveBeenCalled();
  });
});
