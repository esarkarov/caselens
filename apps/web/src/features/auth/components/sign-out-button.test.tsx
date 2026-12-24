import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { leavePage } from '../leave-page';
import type * as SessionChannel from '../session-channel';
import { announceSignOut } from '../session-channel';
import { SessionBoundary, useUnsentWarning } from './session-boundary';
import { SignOutButton } from './sign-out-button';

vi.mock('../leave-page', () => ({ leavePage: vi.fn() }));
vi.mock('../session-channel', async (original) => ({
  ...(await original<typeof SessionChannel>()),
  announceSignOut: vi.fn(),
}));
const left = vi.mocked(leavePage);
const announced = vi.mocked(announceSignOut);

type Answer = readonly [number, unknown] | 'no answer' | Promise<readonly [number, unknown]>;
const server: { signOut: () => Answer; sent: { path: string; token: string | null }[] } = {
  signOut: () => [200, { success: true }],
  sent: [],
};
const refused = (status: number, code: string, message = 'no'): Answer => [
  status,
  { error: { code, message, requestId: 'r' } },
];
const NOT_VERIFIED = 'The request could not be verified. Reload the page and try again.';

function Unsent({ unsent }: Readonly<{ unsent: boolean }>) {
  useUnsentWarning(unsent);
  return <p>Case content</p>;
}

function show(unsent = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['cases', 'list'], { items: ['HG-1001'] });
  render(
    <QueryClientProvider client={client}>
      <SessionBoundary>
        <SignOutButton />
        <Unsent unsent={unsent} />
      </SessionBoundary>
    </QueryClientProvider>,
  );
  return { client, user: userEvent.setup() };
}

const signOutButton = () => screen.getByRole('button', { name: /^Sign(ing)? out/ });
const signOuts = () => server.sent.filter((request) => request.path === '/api/v1/auth/sign-out');

describe('SignOutButton', () => {
  let token = '';

  beforeEach(() => {
    left.mockClear();
    announced.mockClear();
    server.sent = [];
    server.signOut = () => [200, { success: true }];
    token = globalThis.crypto.randomUUID();
    document.cookie = `caselens-csrf=${token}`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const path = new URL(request.url).pathname;
        server.sent.push({ path, token: request.headers.get('x-csrf-token') });
        const answer = path === '/api/v1/auth/sign-out' ? server.signOut() : ([200, {}] as const);
        if (answer === 'no answer') throw new TypeError('Failed to fetch');
        const [status, body] = await answer;
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = 'caselens-csrf=; max-age=0';
  });

  it('signs out with the CSRF token, tells the other tabs, and clears', async () => {
    const { client, user } = show();

    await user.click(signOutButton());

    await waitFor(() => {
      expect(left.mock.calls).toEqual([['signed_out']]);
    });
    expect(signOuts()).toEqual([{ path: '/api/v1/auth/sign-out', token }]);
    expect(announced).toHaveBeenCalledOnce();
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(screen.queryByText('Case content')).toBeNull();
  });

  it('counts a 401 as signed out: the session had already ended', async () => {
    server.signOut = () => refused(401, 'unauthenticated');
    const { user } = show();

    await user.click(signOutButton());

    await waitFor(() => {
      expect(left.mock.calls).toEqual([['signed_out']]);
    });
  });

  it('says it is signing out while it waits, and cannot be pressed twice', async () => {
    let finish: (answer: readonly [number, unknown]) => void = () => undefined;
    server.signOut = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const { user } = show();

    await user.click(signOutButton());

    expect(signOutButton()).toHaveTextContent('Signing out…');
    expect(signOutButton()).toHaveAttribute('aria-disabled', 'true');
    await user.click(signOutButton());
    expect(signOuts()).toHaveLength(1);
    finish([200, {}]);
    await waitFor(() => {
      expect(left).toHaveBeenCalledOnce();
    });
  });

  it.each([
    ['a 500', () => refused(500, 'internal_error')],
    ['a 503', () => refused(503, 'service_unavailable')],
    ['no answer', (): Answer => 'no answer'],
  ])(
    'clears nothing and goes nowhere after %s, and says the server did not confirm it',
    async (_, answer) => {
      server.signOut = answer;
      const { client, user } = show();

      await user.click(signOutButton());

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Not signed out: the server did not confirm it. Try again.',
      );
      expect(left).not.toHaveBeenCalled();
      expect(announced).not.toHaveBeenCalled();
      expect(client.getQueryData(['cases', 'list'])).toBeDefined();
      expect(screen.getByText('Case content')).toBeInTheDocument();
      expect(signOutButton()).toHaveTextContent('Sign out');
    },
  );

  it('asks for a reload when the server refused the CSRF token', async () => {
    server.signOut = () => refused(403, 'forbidden', NOT_VERIFIED);
    const { client, user } = show();

    await user.click(signOutButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not signed out: this page is out of date. Reload the page, then sign out.',
    );
    expect(left).not.toHaveBeenCalled();
    expect(client.getQueryData(['cases', 'list'])).toBeDefined();
  });

  describe('with text that has not been sent', () => {
    const dialog = () => screen.getByRole('dialog', { name: 'Sign out?' });

    it('asks first, with Stay before Sign out', async () => {
      const { user } = show(true);

      await user.click(signOutButton());

      expect(dialog()).toHaveTextContent('Text you have not sent will be lost.');
      const choices = [...dialog().querySelectorAll('button')].map((button) => button.textContent);
      expect(choices).toEqual(['Stay', 'Sign out']);
      expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus();
      expect(signOuts()).toEqual([]);
    });

    it('keeps focus inside the question until it is answered', async () => {
      const { user } = show(true);
      const outside = signOutButton();
      await user.click(outside);

      act(() => {
        outside.focus();
      });
      expect(dialog()).toContainElement(document.activeElement as HTMLElement);
      within(dialog()).getByRole('button', { name: 'Stay' }).focus();
      await user.tab();
      expect(within(dialog()).getByRole('button', { name: 'Sign out' })).toHaveFocus();
      await user.tab();
      expect(within(dialog()).getByRole('button', { name: 'Stay' })).toHaveFocus();
      await user.tab({ shift: true });
      expect(within(dialog()).getByRole('button', { name: 'Sign out' })).toHaveFocus();
      expect(signOuts()).toEqual([]);
    });

    it.each([
      ['Stay', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByText('Stay'))],
      ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ])('stays signed in after %s and gives focus back to the button', async (_, stay) => {
      const { user } = show(true);
      await user.click(signOutButton());

      await stay(user);

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(signOutButton()).toHaveFocus();
      expect(signOuts()).toEqual([]);
      expect(screen.getByText('Case content')).toBeInTheDocument();
    });

    it('signs out after Sign out, with focus on the button while it waits', async () => {
      let finish: (answer: readonly [number, unknown]) => void = () => undefined;
      server.signOut = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      const { user } = show(true);
      await user.click(signOutButton());

      await user.click(screen.getByRole('button', { name: 'Sign out' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(signOutButton()).toHaveFocus();
      expect(signOuts()).toHaveLength(1);
      finish([200, {}]);
      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
    });

    it('does not ask once the text is gone', async () => {
      const { user } = show(false);

      await user.click(signOutButton());

      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => {
        expect(signOuts()).toHaveLength(1);
      });
    });
  });
});
