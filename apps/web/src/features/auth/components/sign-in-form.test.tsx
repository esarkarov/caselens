import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SignInForm } from './sign-in-form';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const PASSWORD = 'a-synthetic-password';
const WRONG = { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' };
const envelope = (code: string, message: string) => ({
  error: { code, message, requestId: 'r' },
});

const server: {
  status: number;
  body: unknown;
  retryAfter?: string;
  answer?: () => Promise<Response>;
} = { status: 200, body: {} };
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

const submitButton = () => screen.getByRole('button', { name: /^Sign(ing)? in/ });

async function signIn(user: ReturnType<typeof userEvent.setup>, email = 'manager@harbor.example') {
  await user.clear(screen.getByLabelText('Email'));
  await user.type(screen.getByLabelText('Email'), email);
  await user.clear(screen.getByLabelText('Password'));
  await user.type(screen.getByLabelText('Password'), PASSWORD);
  await user.click(submitButton());
}

describe('SignInForm', () => {
  beforeEach(() => {
    push.mockClear();
    sent.length = 0;
    server.status = 200;
    server.body = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        sent.push({
          method: request.method,
          path: new URL(request.url).pathname,
          body: await request.text(),
        });
        if (server.answer !== undefined) return server.answer();
        const text = typeof server.body === 'string';
        return new Response(text ? (server.body as string) : JSON.stringify(server.body), {
          status: server.status,
          headers: {
            'content-type': text ? 'text/plain' : 'application/json',
            ...(server.retryAfter === undefined ? {} : { 'retry-after': server.retryAfter }),
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete server.retryAfter;
    delete server.answer;
  });

  it('names the wait of a 429 with the same words for any email, and signs nobody in', async () => {
    server.status = 429;
    server.retryAfter = '60';
    const { user } = show();

    await signIn(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^Error: Too many attempts\. Try again in 1 minute\.$/);
    const shown = alert.textContent;
    await signIn(user, 'nobody-at-all@harbor.example');

    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(shown);
    expect(push).not.toHaveBeenCalled();
  });

  it('signs in through the API, drops cached data and opens the case list', async () => {
    const { client, user } = show();

    await signIn(user);

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith('/cases');
    });
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/v1/auth/sign-in/email',
        body: JSON.stringify({ email: 'manager@harbor.example', password: PASSWORD }),
      },
    ]);
    expect(client.getQueryData(['cases', 'list'])).toBeUndefined();
  });

  const WRONG_WORDS = 'Email or password is not correct.';
  const ADDRESS_WORDS = `Sign-in is not accepted from this address: ${globalThis.location.origin}. Open CaseLens at the address you were given.`;
  const DOWN_WORDS = 'CaseLens cannot sign you in right now. Try again in a moment.';
  const OTHER_WORDS = 'Sign-in failed. Try again.';

  it.each([
    ['a wrong email or password', 401, WRONG, WRONG_WORDS],
    [
      'an address that is not accepted',
      403,
      envelope('forbidden', 'Origin not allowed'),
      ADDRESS_WORDS,
    ],
    [
      'too many attempts without a time',
      429,
      envelope('too_many_requests', 'Too many requests'),
      'Too many attempts. Wait a moment and try again.',
    ],
    [
      'a failure of the server',
      500,
      envelope('internal_error', 'Internal server error'),
      DOWN_WORDS,
    ],
    ['a proxy that finds no server', 500, 'Internal Server Error', DOWN_WORDS],
    ['a gateway without a server', 502, 'Bad gateway', DOWN_WORDS],
    [
      'a database that is down',
      503,
      envelope('service_unavailable', 'Database is not reachable'),
      DOWN_WORDS,
    ],
    ['a 403 for another reason', 403, envelope('forbidden', 'Something else'), OTHER_WORDS],
    ['a 403 of Better Auth', 403, { code: 'EMAIL_NOT_VERIFIED', message: 'no' }, OTHER_WORDS],
    ['a 401 for another reason', 401, { code: 'FAILED_TO_CREATE_SESSION' }, OTHER_WORDS],
    ['an email the server cannot read', 400, { code: 'INVALID_EMAIL', message: 'no' }, OTHER_WORDS],
  ])('explains %s without leaving the page', async (_, status, body, words) => {
    server.status = status;
    server.body = body;
    const { user } = show();

    await signIn(user);

    expect((await screen.findByRole('alert')).textContent).toBe(`Error: ${words}`);
    expect(push).not.toHaveBeenCalled();
  });

  it('explains a missing connection', async () => {
    server.answer = () => Promise.reject(new TypeError('Failed to fetch'));
    const { user } = show();

    await signIn(user);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Error: No connection to the server. Check your network and try again.',
    );
  });

  describe('after a failure', () => {
    it('keeps the email, clears a wrong password and puts the focus there', async () => {
      server.status = 401;
      server.body = WRONG;
      const { user } = show();

      await signIn(user);

      const alert = await screen.findByRole('alert');
      const password = screen.getByLabelText('Password');
      expect(password).toHaveValue('');
      expect(password).toHaveFocus();
      expect(password).toHaveAccessibleDescription(`Error: ${WRONG_WORDS}`);
      expect(screen.getByLabelText('Email')).toHaveValue('manager@harbor.example');
      expect(
        alert.compareDocumentPosition(screen.getByLabelText('Email')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('marks both fields alike, so it never says which one is wrong', async () => {
      server.status = 401;
      server.body = WRONG;
      const { user } = show();

      await signIn(user);
      await screen.findByRole('alert');

      expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    });

    it('keeps both fields and focuses the message when they are not the reason', async () => {
      server.status = 500;
      const { user } = show();

      await signIn(user);

      expect(await screen.findByRole('alert')).toHaveFocus();
      expect(screen.getByLabelText('Password')).toHaveValue(PASSWORD);
      expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid');
      expect(screen.getByLabelText('Email')).toHaveValue('manager@harbor.example');
    });
  });

  it('says that it is signing in, keeps the focus and sends one request for a double click', async () => {
    const held = Promise.withResolvers<Response>();
    server.answer = () => held.promise;
    const { user } = show();
    await user.type(screen.getByLabelText('Email'), 'manager@harbor.example');
    await user.type(screen.getByLabelText('Password'), PASSWORD);

    await user.dblClick(submitButton());

    const button = await screen.findByRole('button', { name: 'Signing in…' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    await user.type(screen.getByLabelText('Password'), '{Enter}');
    expect(sent).toHaveLength(1);

    held.resolve(new Response('{}', { status: 200 }));
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    await user.click(submitButton());
    expect(sent).toHaveLength(1);
  });

  it('sends one request for two submits at once, and lets the person try again', async () => {
    server.status = 500;
    const { user } = show();
    await user.type(screen.getByLabelText('Email'), 'manager@harbor.example');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    const form = screen.getByLabelText<HTMLInputElement>('Password').form;
    const submitTwice = () => {
      act(() => {
        for (let count = 0; count < 2; count += 1) {
          form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      });
    };

    submitTwice();
    await screen.findByRole('alert');
    expect(sent).toHaveLength(1);

    submitTwice();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    await screen.findByRole('button', { name: 'Sign in' });
    expect(sent).toHaveLength(2);
  });

  it('keeps and sends what the browser filled in before React was ready', async () => {
    const tree = (
      <QueryClientProvider client={new QueryClient()}>
        <SignInForm />
      </QueryClientProvider>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(tree);
    document.body.append(container);
    const email = screen.getByLabelText<HTMLInputElement>('Email');
    const password = screen.getByLabelText<HTMLInputElement>('Password');
    email.value = 'manager@harbor.example';
    password.value = PASSWORD;

    render(tree, { container, hydrate: true });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(email).toHaveValue('manager@harbor.example');
    expect(password).toHaveValue(PASSWORD);

    await user.click(submitButton());
    await waitFor(() => {
      expect(sent.map(({ body }) => body)).toEqual([
        JSON.stringify({ email: 'manager@harbor.example', password: PASSWORD }),
      ]);
    });
  });

  it('leaves an empty field and a bad address to the browser, and sends nothing', async () => {
    const { user } = show();
    const email = screen.getByLabelText('Email');
    const password = screen.getByLabelText('Password');
    expect(email).toBeRequired();
    expect(password).toBeRequired();

    await user.click(submitButton());
    await user.type(email, 'no-address');
    await user.type(password, PASSWORD);
    await user.click(submitButton());

    expect(email).toBeInvalid();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('gives the fields no name, so a form sent before React is ready holds no password', async () => {
    const { user } = show();
    const password = screen.getByLabelText<HTMLInputElement>('Password');
    await user.type(password, PASSWORD);

    expect(screen.getByLabelText('Email')).not.toHaveAttribute('name');
    expect(password).not.toHaveAttribute('name');
    expect(password.form).not.toBeNull();
    expect([...new FormData(password.form ?? undefined)]).toEqual([]);
  });

  describe('the password button', () => {
    it('says what it does, keeps the focus and the text, and sends nothing', async () => {
      const { user } = show();
      const password = screen.getByLabelText('Password');
      expect(password).toHaveAttribute('type', 'password');
      await user.type(password, PASSWORD);

      await user.click(screen.getByRole('button', { name: 'Show password' }));
      expect(password).toHaveAttribute('type', 'text');
      expect(password).toHaveFocus();
      expect(password).toHaveValue(PASSWORD);

      await user.click(screen.getByRole('button', { name: 'Hide password' }));
      expect(password).toHaveAttribute('type', 'password');
      expect(sent).toEqual([]);
    });

    it('works by keyboard and keeps the focus on itself', async () => {
      const { user } = show();
      screen.getByRole('button', { name: 'Show password' }).focus();

      await user.keyboard('{Enter}');

      expect(screen.getByRole('button', { name: 'Hide password' })).toHaveFocus();
      expect(sent).toEqual([]);
    });

    it('is hidden again when the browser brings the page back', async () => {
      const { user } = show();
      await user.click(screen.getByRole('button', { name: 'Show password' }));

      fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));

      expect(await screen.findByRole('button', { name: 'Show password' })).toBeInTheDocument();
      expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    });
  });

  it('tells password managers what the fields are, and offers nothing that does not work', () => {
    show();

    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.queryByRole('link')).toBeNull();
  });
});
