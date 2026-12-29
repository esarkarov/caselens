import type { Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeProvider } from '@/shared/ui/theme-provider';
import type { ExplicitTheme } from '@/shared/utils/theme';

import type * as SessionChannel from '../api/session-channel';
import { announceSignOut } from '../api/session-channel';
import { useUnsentWarning } from '../hooks/use-unsent-warning';
import { leavePage } from '../utils/leave-page';
import { AccountMenu } from './account-menu';
import { SessionBoundary } from './session-boundary';
import { SignOutProvider } from './sign-out';

vi.mock('../utils/leave-page', () => ({ leavePage: vi.fn() }));
vi.mock('../api/session-channel', async (original) => ({
  ...(await original<typeof SessionChannel>()),
  announceSignOut: vi.fn(),
}));
const left = vi.mocked(leavePage);
const announced = vi.mocked(announceSignOut);

type Answer = readonly [number, unknown] | 'no answer' | Promise<readonly [number, unknown]>;
const server: {
  role: Role;
  name?: string;
  signOut: () => Answer;
  sent: { path: string; token: string | null }[];
} = {
  role: 'manager',
  signOut: () => [200, { success: true }],
  sent: [],
};
const refused = (status: number, code: string, message = 'no'): Answer => [
  status,
  { error: { code, message, requestId: 'r' } },
];
const NOT_VERIFIED = 'The request could not be verified. Reload the page and try again.';
const ORG = globalThis.crypto.randomUUID();
const me = () => ({
  principal: { userId: globalThis.crypto.randomUUID(), organizationId: ORG, role: server.role },
  organization: { id: ORG, name: 'Harbor Goods', slug: 'harbor' },
  ...(server.name === undefined ? {} : { name: server.name }),
});

function Unsent({ unsent }: Readonly<{ unsent: boolean }>) {
  useUnsentWarning(unsent);
  return <p>Case content</p>;
}

function show({ unsent = false, theme = null as ExplicitTheme | null } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['cases', 'list'], { items: ['HG-1001'] });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider initial={theme}>
        <SessionBoundary>
          <SignOutProvider>
            <AccountMenu />
            <Unsent unsent={unsent} />
          </SignOutProvider>
        </SessionBoundary>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { client, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

const accountButton = () => screen.findByRole('button', { name: 'Account: Manager' });
const openMenu = async (user: User) => {
  await user.click(await accountButton());
  return screen.getByRole('menu');
};
const chooseSignOut = async (user: User) => {
  const menu = await openMenu(user);
  await user.click(within(menu).getByRole('menuitem', { name: /^Sign(ing)? out/ }));
};
const signOuts = () => server.sent.filter((request) => request.path === '/api/v1/auth/sign-out');
const clearThemeCookie = () => {
  document.cookie = 'cl-theme=; Path=/; Max-Age=0';
};

describe('AccountMenu', () => {
  let token = '';

  beforeEach(() => {
    left.mockClear();
    announced.mockClear();
    server.sent = [];
    server.role = 'manager';
    delete server.name;
    server.signOut = () => [200, { success: true }];
    token = globalThis.crypto.randomUUID();
    document.cookie = `caselens-csrf=${token}`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const path = new URL(request.url).pathname;
        server.sent.push({ path, token: request.headers.get('x-csrf-token') });
        const answer =
          path === '/api/v1/auth/sign-out'
            ? server.signOut()
            : path === '/api/v1/me'
              ? ([200, me()] as const)
              : ([200, {}] as const);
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
    delete document.documentElement.dataset.theme;
    clearThemeCookie();
  });

  describe('the button', () => {
    it.each([
      ['tier1', 'Tier 1 agent', 'T'],
      ['tier2', 'Tier 2 agent', 'T'],
      ['manager', 'Manager', 'M'],
      ['admin', 'Administrator', 'A'],
    ] as const)(
      'is named after the %s role, with its initial for the rail',
      async (role, label, initial) => {
        server.role = role;
        show();

        const button = await screen.findByRole('button', { name: `Account: ${label}` });
        expect(button).toHaveAttribute('aria-haspopup', 'menu');
        expect(within(button).getByText(initial)).toHaveAttribute('aria-hidden', 'true');
      },
    );

    it.each([
      ['tier1', 'Tier 1 agent'],
      ['tier2', 'Tier 2 agent'],
      ['manager', 'Manager'],
      ['admin', 'Administrator'],
    ] as const)('shows the name of a %s with the role below it', async (role, label) => {
      server.role = role;
      server.name = 'Émile Zola';
      show();

      const button = await screen.findByRole('button', { name: `Account: Émile Zola, ${label}` });
      const name = within(button).getByText('Émile Zola');
      expect(
        name.compareDocumentPosition(within(button).getByText(label)) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(within(button).getByText('É')).toHaveAttribute('aria-hidden', 'true');
    });

    it('cuts a very long name on the screen only', async () => {
      server.name = `${'Wolfeschlegel'.repeat(15)} Sr`;
      show();

      const button = await screen.findByRole('button', {
        name: `Account: ${server.name}, Manager`,
      });
      expect(within(button).getByText(server.name)).toHaveClass('truncate');
    });

    it('opens a menu that hides nothing else from assistive technology', async () => {
      const { user } = show();

      await openMenu(user);

      expect(screen.getByText('Case content').closest('[aria-hidden="true"]')).toBeNull();
      expect(document.querySelector('[data-aria-hidden]')).toBeNull();
    });

    it('shows nothing before /me answers', () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => new Promise(() => undefined)),
      );
      show();

      expect(screen.queryByRole('button')).toBeNull();
    });
  });

  describe('Theme', () => {
    it('offers System, Light and Dark in a group named Theme, with the current choice checked', async () => {
      const { user } = show({ theme: 'dark' });
      const menu = await openMenu(user);

      const group = within(menu).getByRole('group', { name: 'Theme' });
      expect(
        within(group)
          .getAllByRole('menuitemradio')
          .map((item) => item.textContent),
      ).toEqual(['System', 'Light', 'Dark']);
      expect(within(group).getByRole('menuitemradio', { name: 'System' })).not.toBeChecked();
      expect(within(group).getByRole('menuitemradio', { name: 'Light' })).not.toBeChecked();
      expect(within(group).getByRole('menuitemradio', { name: 'Dark' })).toBeChecked();
    });

    it('checks System when the server found no choice', async () => {
      const { user } = show();
      const menu = await openMenu(user);

      expect(within(menu).getByRole('menuitemradio', { name: 'System' })).toBeChecked();
    });

    it('changes the page at once, keeps the choice in the cookie, and closes the menu', async () => {
      const { user } = show();

      await user.click(within(await openMenu(user)).getByRole('menuitemradio', { name: 'Dark' }));

      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.documentElement.dataset.theme).toBe('dark');
      expect(document.cookie).toContain('cl-theme=dark');
      expect(
        within(await openMenu(user)).getByRole('menuitemradio', { name: 'Dark' }),
      ).toBeChecked();

      await user.click(screen.getByRole('menuitemradio', { name: 'Light' }));

      expect(document.documentElement.dataset.theme).toBe('light');
      expect(document.cookie).toContain('cl-theme=light');
    });

    it('follows the system again and deletes the cookie when System is chosen', async () => {
      document.documentElement.dataset.theme = 'light';
      document.cookie = 'cl-theme=light; Path=/';
      const { user } = show({ theme: 'light' });

      await user.click(within(await openMenu(user)).getByRole('menuitemradio', { name: 'System' }));

      expect(document.documentElement).not.toHaveAttribute('data-theme');
      expect(document.cookie).not.toContain('cl-theme');
    });

    it('is operable with the keyboard', async () => {
      const { user } = show();
      (await accountButton()).focus();

      await user.keyboard('{Enter}');
      expect(screen.getByRole('menuitemradio', { name: 'System' })).toHaveFocus();
      await user.keyboard('{ArrowDown}{Enter}');

      expect(document.documentElement.dataset.theme).toBe('light');
      expect(screen.queryByRole('menu')).toBeNull();
      expect(await accountButton()).toHaveFocus();
    });
  });

  describe('Sign out', () => {
    it('signs out with the CSRF token, tells the other tabs, and clears, title included', async () => {
      const { client, user } = show();
      document.title = 'HG-1001 · CaseLens';

      await chooseSignOut(user);

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
      expect(signOuts()).toEqual([{ path: '/api/v1/auth/sign-out', token }]);
      expect(announced).toHaveBeenCalledOnce();
      expect(client.getQueryCache().getAll()).toEqual([]);
      expect(screen.queryByText('Case content')).toBeNull();
      expect(screen.queryByText(/Manager/)).toBeNull();
      expect(document.title).toBe('CaseLens');
    });

    it('counts a 401 as signed out: the session had already ended', async () => {
      server.signOut = () => refused(401, 'unauthenticated');
      const { user } = show();

      await chooseSignOut(user);

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
    });

    it('says it is signing out outside the closed menu while it waits, and cannot be chosen twice', async () => {
      let finish: (answer: readonly [number, unknown]) => void = () => undefined;
      server.signOut = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      const { user } = show();

      await chooseSignOut(user);

      expect(screen.queryByRole('menu')).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent('Signing out…');
      const item = within(await openMenu(user)).getByRole('menuitem', { name: 'Signing out…' });
      expect(item).toHaveAttribute('aria-disabled', 'true');
      await user.click(item);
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
      'clears nothing and goes nowhere after %s, says outside the menu that the server did not confirm it, and gives focus back',
      async (_, answer) => {
        server.signOut = answer;
        const { client, user } = show();

        await chooseSignOut(user);

        expect(await screen.findByRole('alert')).toHaveTextContent(
          'Not signed out: the server did not confirm it. Try again.',
        );
        expect(screen.queryByRole('menu')).toBeNull();
        expect(await accountButton()).toHaveFocus();
        expect(left).not.toHaveBeenCalled();
        expect(announced).not.toHaveBeenCalled();
        expect(client.getQueryData(['cases', 'list'])).toBeDefined();
        expect(screen.getByText('Case content')).toBeInTheDocument();
        expect(
          within(await openMenu(user)).getByRole('menuitem', { name: 'Sign out' }),
        ).not.toHaveAttribute('aria-disabled');
      },
    );

    it('lets the failure be dismissed, with focus back on the button', async () => {
      server.signOut = () => refused(500, 'internal_error');
      const { user } = show();
      await chooseSignOut(user);
      await screen.findByRole('alert');

      await user.click(screen.getByRole('button', { name: 'Dismiss' }));

      expect(screen.queryByRole('alert')).toBeNull();
      expect(await accountButton()).toHaveFocus();
    });

    it('asks for a reload when the server refused the CSRF token', async () => {
      server.signOut = () => refused(403, 'forbidden', NOT_VERIFIED);
      const { client, user } = show();

      await chooseSignOut(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Not signed out: this page is out of date. Reload the page, then sign out.',
      );
      expect(left).not.toHaveBeenCalled();
      expect(client.getQueryData(['cases', 'list'])).toBeDefined();
    });

    describe('with text that has not been sent', () => {
      const dialog = () => screen.getByRole('dialog', { name: 'Sign out?' });

      it('asks first, with Stay before Sign out', async () => {
        const { user } = show({ unsent: true });

        await chooseSignOut(user);

        expect(dialog()).toHaveTextContent('Text you have not sent will be lost.');
        const choices = [...dialog().querySelectorAll('button')].map(
          (button) => button.textContent,
        );
        expect(choices).toEqual(['Stay', 'Sign out']);
        expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus();
        expect(signOuts()).toEqual([]);
      });

      it('keeps focus inside the question until it is answered', async () => {
        const { user } = show({ unsent: true });
        const outside = await accountButton();
        await chooseSignOut(user);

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
        ['Stay', (user: User) => user.click(screen.getByText('Stay'))],
        ['Escape', (user: User) => user.keyboard('{Escape}')],
      ])('stays signed in after %s and gives focus back to the button', async (_, stay) => {
        const { user } = show({ unsent: true });
        await chooseSignOut(user);

        await stay(user);

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(await accountButton()).toHaveFocus();
        expect(signOuts()).toEqual([]);
        expect(screen.getByText('Case content')).toBeInTheDocument();
      });

      it('signs out after Sign out, with focus on the button while it waits', async () => {
        let finish: (answer: readonly [number, unknown]) => void = () => undefined;
        server.signOut = () =>
          new Promise((resolve) => {
            finish = resolve;
          });
        const { user } = show({ unsent: true });
        await chooseSignOut(user);

        await user.click(within(dialog()).getByRole('button', { name: 'Sign out' }));

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(await accountButton()).toHaveFocus();
        expect(screen.getByRole('status')).toHaveTextContent('Signing out…');
        expect(signOuts()).toHaveLength(1);
        finish([200, {}]);
        await waitFor(() => {
          expect(left.mock.calls).toEqual([['signed_out']]);
        });
      });

      it('does not ask once the text is gone', async () => {
        const { user } = show({ unsent: false });

        await chooseSignOut(user);

        expect(screen.queryByRole('dialog')).toBeNull();
        await waitFor(() => {
          expect(signOuts()).toHaveLength(1);
        });
      });
    });
  });
});
