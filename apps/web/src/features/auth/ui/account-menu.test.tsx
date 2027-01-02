import type { Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { meQuery } from '@/entities/person';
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
  me: () => Answer;
  signOut: () => Answer;
  sent: { path: string; token: string | null }[];
} = {
  role: 'manager',
  me: () => [200, me()],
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
const dialog = () => screen.getByRole('dialog', { name: 'Sign out?' });
const chooseSignOut = async (user: User) => {
  const menu = await openMenu(user);
  await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
};
const signOutNow = async (user: User) => {
  await chooseSignOut(user);
  await user.click(within(dialog()).getByRole('button', { name: 'Sign out' }));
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
    server.me = () => [200, me()];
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
              ? server.me()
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

  describe('when the person cannot be loaded', () => {
    const plainButton = () => screen.findByRole('button', { name: 'Account' });

    beforeEach(() => {
      server.me = () => refused(500, 'internal_error');
    });

    it('still has its place, named "Account", with the theme and "Sign out"', async () => {
      const { user } = show();

      const button = await plainButton();
      expect(button).toHaveTextContent(/^Account$/);
      await user.click(button);

      const menu = screen.getByRole('menu');
      expect(within(menu).getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();
      expect(within(menu).getByRole('menuitemradio', { name: 'System' })).toBeChecked();
    });

    it('asks as always, goes back to the button after Stay, and signs out with one request', async () => {
      const { user } = show();
      await user.click(await plainButton());
      await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
      expect(within(dialog()).getByRole('button', { name: 'Stay' })).toHaveFocus();
      expect(signOuts()).toEqual([]);

      await user.click(within(dialog()).getByRole('button', { name: 'Stay' }));
      expect(await plainButton()).toHaveFocus();

      await user.click(await plainButton());
      await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
      await user.click(within(dialog()).getByRole('button', { name: 'Sign out' }));

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
      expect(signOuts()).toEqual([{ path: '/api/v1/auth/sign-out', token }]);
      expect(announced).toHaveBeenCalledOnce();
    });

    it('stays the same button, with its focus, while the person is read again and is there', async () => {
      const { client, user } = show();
      const button = await plainButton();
      let answer: (value: readonly [number, unknown]) => void = () => undefined;
      server.me = () =>
        new Promise((resolve) => {
          answer = resolve;
        });
      button.focus();

      act(() => {
        void client.refetchQueries({ queryKey: meQuery().queryKey });
      });
      await waitFor(() => {
        expect(client.getQueryState(meQuery().queryKey)?.fetchStatus).toBe('fetching');
      });
      expect(await plainButton()).toBe(button);
      await act(async () => {
        answer([200, me()]);
        await Promise.resolve();
      });

      expect(await accountButton()).toBe(button);
      expect(button).toHaveFocus();
      await openMenu(user);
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

      await signOutNow(user);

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

      await signOutNow(user);

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
    });

    it('keeps the question open while it waits, where nothing sends, stays or closes', async () => {
      let finish: (answer: readonly [number, unknown]) => void = () => undefined;
      server.signOut = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      const { user } = show();

      await signOutNow(user);

      const pending = within(dialog()).getByRole('button', { name: 'Signing out…' });
      expect(pending).toHaveFocus();
      expect(pending).toHaveAttribute('aria-disabled', 'true');
      expect(within(dialog()).getByRole('status')).toHaveTextContent(/^Signing out…$/);
      const stay = within(dialog()).getByRole('button', { name: 'Stay' });
      expect(stay).toHaveAttribute('aria-disabled', 'true');

      await user.click(pending);
      await user.click(stay);
      await user.keyboard('{Escape}');
      const [overlay] = document.querySelectorAll('.bg-nav\\/65');
      if (overlay) await user.click(overlay);

      expect(dialog()).toBeInTheDocument();
      expect(signOuts()).toHaveLength(1);
      expect(left).not.toHaveBeenCalled();
      finish([200, {}]);
      await waitFor(() => {
        expect(left).toHaveBeenCalledOnce();
      });
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it.each([
      ['a 500', () => refused(500, 'internal_error')],
      ['a 503', () => refused(503, 'service_unavailable')],
      ['no answer', (): Answer => 'no answer'],
    ])(
      'clears nothing and goes nowhere after %s, and says in the dialog that the result is not known',
      async (_, answer) => {
        server.signOut = answer;
        const { client, user } = show();

        await signOutNow(user);

        const message = await within(dialog()).findByRole('alert');
        expect(message).toHaveTextContent(
          /^Warning: Result not known\. The server did not confirm that you are signed out\. Try again\.$/,
        );
        expect(message).not.toHaveTextContent(/Not signed out|Error/);
        expect(within(dialog()).getByRole('button', { name: 'Try again' })).toHaveFocus();
        expect(left).not.toHaveBeenCalled();
        expect(announced).not.toHaveBeenCalled();
        expect(client.getQueryData(['cases', 'list'])).toBeDefined();
        expect(screen.getByText('Case content')).toBeInTheDocument();
        expect(signOuts()).toHaveLength(1);
      },
    );

    it('calls it a failure when the server refused it', async () => {
      server.signOut = () => refused(429, 'too_many_requests');
      const { user } = show();

      await signOutNow(user);

      expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
        /^Error: Not signed out: the server refused it\. Try again\.$/,
      );
    });

    it('tries again from the dialog with one request for two fast clicks, and then signs out', async () => {
      server.signOut = () => refused(500, 'internal_error');
      const { user } = show();
      await signOutNow(user);
      await within(dialog()).findByRole('alert');
      let finish: (answer: readonly [number, unknown]) => void = () => undefined;
      server.signOut = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      const again = within(dialog()).getByRole('button', { name: 'Try again' });

      act(() => {
        again.click();
        again.click();
      });

      await waitFor(() => {
        expect(signOuts()).toHaveLength(2);
      });
      expect(within(dialog()).queryByRole('alert')).toBeNull();
      expect(again).toHaveTextContent('Signing out…');
      finish([200, {}]);
      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
      expect(signOuts()).toHaveLength(2);
      expect(announced).toHaveBeenCalledOnce();
    });

    it('lets the person stay after a failure, with focus back on the button and no old message', async () => {
      server.signOut = () => refused(500, 'internal_error');
      const { user } = show();
      await signOutNow(user);
      await within(dialog()).findByRole('alert');

      await user.click(within(dialog()).getByRole('button', { name: 'Stay' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await accountButton()).toHaveFocus();
      expect(screen.queryByRole('alert')).toBeNull();
      await chooseSignOut(user);
      expect(within(dialog()).queryByRole('alert')).toBeNull();
      expect(within(dialog()).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    });

    it('asks for a reload when the server refused the CSRF token', async () => {
      server.signOut = () => refused(403, 'forbidden', NOT_VERIFIED);
      const { client, user } = show();

      await signOutNow(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /^Error: Not signed out: this page is out of date\. Reload the page, then sign out\.$/,
      );
      expect(left).not.toHaveBeenCalled();
      expect(client.getQueryData(['cases', 'list'])).toBeDefined();
    });

    describe('when the answer is slow', () => {
      const SLOW = 'This is taking longer than usual.';
      let finish: (answer: readonly [number, unknown]) => void = () => undefined;
      const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
      const pass = (ms: number) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      const press = (button: HTMLElement) => {
        act(() => {
          button.click();
        });
      };
      const escape = () => {
        act(() => {
          document.activeElement?.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
          );
        });
      };
      const sendAndWait = async (onFakeClock: () => void = () => undefined) => {
        server.signOut = () =>
          new Promise((resolve) => {
            finish = resolve;
          });
        const shown = show();
        await chooseSignOut(shown.user);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        onFakeClock();
        press(inDialog('Sign out'));
        await pass(0);
        expect(signOuts()).toHaveLength(1);
        return shown;
      };

      afterEach(() => {
        // First the stubs that stand on the controlled clock, then the clock itself.
        vi.unstubAllGlobals();
        vi.useRealTimers();
      });

      it('stays locked and says nothing more before 10 seconds', async () => {
        await sendAndWait();

        await pass(9_900);
        press(inDialog('Stay'));
        escape();

        expect(dialog()).not.toHaveTextContent(SLOW);
        expect(within(dialog()).getByRole('status')).toHaveTextContent('Signing out…');
        expect(inDialog('Stay')).toHaveAttribute('aria-disabled', 'true');
      });

      it.each([
        [
          'Stay',
          () => {
            press(inDialog('Stay'));
          },
        ],
        ['Escape', escape],
      ])(
        'after 10 seconds says so, offers no second request, and closes with %s',
        async (_, stay) => {
          await sendAndWait();

          await pass(10_000);

          expect(within(dialog()).getByRole('status')).toHaveTextContent(SLOW);
          expect(within(dialog()).getByRole('status')).not.toHaveClass('sr-only');
          press(inDialog('Signing out…'));
          await pass(0);
          expect(signOuts()).toHaveLength(1);
          expect(inDialog('Stay')).not.toHaveAttribute('aria-disabled');
          stay();
          await pass(0);
          expect(screen.queryByRole('dialog')).toBeNull();
          expect(screen.getByRole('button', { name: 'Account: Manager' })).toHaveFocus();
          expect(left).not.toHaveBeenCalled();
        },
      );

      it('still waits for the same request when it is opened again', async () => {
        const { user } = await sendAndWait();
        await pass(10_000);
        press(inDialog('Stay'));
        vi.useRealTimers();

        await chooseSignOut(user);

        expect(dialog()).toHaveTextContent(SLOW);
        await user.click(inDialog('Signing out…'));
        expect(signOuts()).toHaveLength(1);
      });

      it('signs out as always when the server confirms it after the person stayed', async () => {
        const { client } = await sendAndWait();
        await pass(10_000);
        press(inDialog('Stay'));

        finish([200, { success: true }]);
        await pass(0);
        await pass(0);

        expect(left.mock.calls).toEqual([['signed_out']]);
        expect(announced).toHaveBeenCalledOnce();
        expect(client.getQueryData(['cases', 'list'])).toBeUndefined();
        expect(screen.queryByText('Case content')).toBeNull();
      });

      it('claims nothing when it fails after the person stayed, and signs out anew', async () => {
        const { client, user } = await sendAndWait();
        await pass(10_000);
        press(inDialog('Stay'));

        finish([500, { error: { code: 'internal_error', message: 'no', requestId: 'r' } }]);
        await pass(0);
        await pass(0);

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(left).not.toHaveBeenCalled();
        expect(client.getQueryData(['cases', 'list'])).toBeDefined();
        vi.useRealTimers();
        server.signOut = () => [200, { success: true }];
        await chooseSignOut(user);
        expect(dialog()).not.toHaveTextContent(SLOW);
        expect(within(dialog()).queryByRole('alert')).toBeNull();
        await user.click(inDialog('Sign out'));
        await waitFor(() => {
          expect(left.mock.calls).toEqual([['signed_out']]);
        });
        expect(signOuts()).toHaveLength(2);
      });

      it('starts the 10 seconds anew for "Try again"', async () => {
        await sendAndWait();
        await pass(9_000);
        finish([500, { error: { code: 'internal_error', message: 'no', requestId: 'r' } }]);
        await pass(0);
        await pass(0);
        press(inDialog('Try again'));
        await pass(0);

        await pass(9_000);
        expect(dialog()).not.toHaveTextContent(SLOW);

        await pass(1_000);
        expect(dialog()).toHaveTextContent(SLOW);
      });

      it.each([
        [
          'the answer has come',
          async () => {
            finish([500, { error: { code: 'internal_error', message: 'no', requestId: 'r' } }]);
            await pass(0);
            await pass(0);
            press(inDialog('Stay'));
          },
        ],
        [
          'the page is gone',
          () => {
            cleanup();
            return Promise.resolve();
          },
        ],
      ])('leaves no timer behind once %s', async (_, close) => {
        const timers = new Set<unknown>();
        await sendAndWait(() => {
          const { setTimeout: start, clearTimeout: stop } = globalThis;
          vi.stubGlobal('setTimeout', (run: () => void, delay?: number) => {
            const timer = start(run, delay);
            if (delay === 10_000) timers.add(timer);
            return timer;
          });
          vi.stubGlobal('clearTimeout', (timer?: ReturnType<typeof setTimeout>) => {
            timers.delete(timer);
            stop(timer);
          });
        });
        expect(timers.size).toBe(1);

        await close();

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(timers.size).toBe(0);
      });
    });

    it('says that unsent text will be lost only while there is some', async () => {
      const LOST = 'Text you have not sent will be lost.';
      const { user } = show({ unsent: false });
      await chooseSignOut(user);
      expect(dialog()).not.toHaveTextContent(LOST);
      cleanup();

      const second = show({ unsent: true });
      await chooseSignOut(second.user);
      expect(dialog()).toHaveTextContent(LOST);
      expect(dialog()).toHaveAccessibleDescription(
        `You will be signed out in every tab of this browser. Warning: ${LOST}`,
      );
    });

    it('sends one request for two fast clicks', async () => {
      const { user } = show();
      await chooseSignOut(user);
      const confirm = within(dialog()).getByRole('button', { name: 'Sign out' });

      act(() => {
        confirm.click();
        confirm.click();
      });

      await waitFor(() => {
        expect(left).toHaveBeenCalledOnce();
      });
      expect(signOuts()).toHaveLength(1);
    });

    describe.each([
      ['with text that has not been sent', true],
      ['without unsent text', false],
    ])('%s', (_, unsent) => {
      it('asks first, with Stay before Sign out', async () => {
        const { user } = show({ unsent });

        await chooseSignOut(user);

        const choices = [...dialog().querySelectorAll('button')].map(
          (button) => button.textContent,
        );
        expect(choices).toEqual(['Stay', 'Sign out']);
        expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus();
        expect(signOuts()).toEqual([]);
      });

      it('keeps focus inside the question until it is answered', async () => {
        const { user } = show({ unsent });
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
      ])('stays signed in after %s and gives focus back to the button', async (_way, stay) => {
        const { user } = show({ unsent });
        await chooseSignOut(user);

        await stay(user);

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(await accountButton()).toHaveFocus();
        expect(signOuts()).toEqual([]);
        expect(screen.getByText('Case content')).toBeInTheDocument();
      });

      it('signs out after Sign out, with focus kept in the dialog while it waits', async () => {
        let finish: (answer: readonly [number, unknown]) => void = () => undefined;
        server.signOut = () =>
          new Promise((resolve) => {
            finish = resolve;
          });
        const { user } = show({ unsent });
        await chooseSignOut(user);

        await user.click(within(dialog()).getByRole('button', { name: 'Sign out' }));

        expect(within(dialog()).getByRole('button', { name: 'Signing out…' })).toHaveFocus();
        expect(screen.getByRole('status')).toHaveTextContent('Signing out…');
        expect(signOuts()).toHaveLength(1);
        finish([200, {}]);
        await waitFor(() => {
          expect(left.mock.calls).toEqual([['signed_out']]);
        });
      });
    });
  });
});
