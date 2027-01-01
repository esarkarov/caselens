import type { Member, Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MemberSettings } from './member-settings';

type Answer = readonly [status: number, body: unknown];

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

const org = globalThis.crypto.randomUUID();

const memberOf = (name: string, role: Role): Member => ({
  id: globalThis.crypto.randomUUID(),
  userId: globalThis.crypto.randomUUID(),
  name,
  email: `${name.split(' ')[0]?.toLowerCase() ?? 'x'}@example.com`,
  role,
});

const ADMIN = memberOf('Dana Admin', 'admin');
const AVERY = memberOf('Avery Tier1', 'tier1');
const CASEY = memberOf('Casey Manager', 'manager');

const refused = (status: number, code: string, message = 'Refused'): Answer => [
  status,
  { error: { code, message, requestId: 'r' } },
];

const sent: Sent[] = [];
const server: {
  me: { userId: string; role: Role };
  meStatus: number;
  members: () => Answer | Promise<Answer>;
  change: (body: unknown) => Answer | Promise<Answer>;
} = {
  me: { userId: ADMIN.userId, role: 'admin' },
  meStatus: 200,
  members: () => [200, { members: [ADMIN, AVERY, CASEY] }],
  change: () => [500, {}],
};

let client: QueryClient;

function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemberSettings />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const table = () => screen.findByRole('table', { name: 'Members and their roles' });
const rowOf = async (name: string) =>
  within(await table())
    .getByRole('rowheader', { name })
    .closest('tr') as HTMLTableRowElement;
const result = () => screen.getByRole('status', { name: 'Role change result' });
const changes = () => sent.filter((one) => one.method === 'PATCH');
const reads = () => sent.filter((one) => one.method === 'GET' && one.path === '/api/v1/members');

async function ask(user: ReturnType<typeof userEvent.setup>, name: string, label: string) {
  await user.selectOptions(await screen.findByLabelText(`New role for ${name}`), label);
  await user.click(screen.getByRole('button', { name: `Change role: ${name}` }));
}

async function confirmChange(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Change role' }));
}

async function announced(text: string) {
  await waitFor(() => {
    expect(result()).toHaveTextContent(text);
  });
}

describe('MemberSettings', () => {
  beforeEach(() => {
    sent.length = 0;
    server.me = { userId: ADMIN.userId, role: 'admin' };
    server.meStatus = 200;
    server.members = () => [200, { members: [ADMIN, AVERY, CASEY] }];
    server.change = () => [500, {}];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        const { pathname } = new URL(input.url);
        const body: unknown = input.method === 'PATCH' ? await input.json() : undefined;
        sent.push({ method: input.method, path: pathname, body });
        let answer: Answer;
        if (pathname === '/api/v1/me' && server.meStatus !== 200) {
          answer = refused(server.meStatus, 'internal_error');
        } else if (pathname === '/api/v1/me') {
          answer = [
            200,
            {
              principal: { userId: server.me.userId, organizationId: org, role: server.me.role },
              organization: { id: org, name: 'Harbor Goods', slug: 'harbor' },
            },
          ];
        } else if (pathname === '/api/v1/policies') {
          answer = [200, { items: [] }];
        } else if (pathname === '/api/v1/members' && input.method === 'GET') {
          answer = await server.members();
        } else if (pathname.startsWith('/api/v1/members/') && input.method === 'PATCH') {
          answer = await server.change(body);
        } else {
          throw new TypeError(`Unexpected request: ${input.method} ${pathname}`);
        }
        return new Response(JSON.stringify(answer[1]), {
          status: answer[0],
          headers: {
            'content-type': 'application/json',
            ...(answer[0] === 429 ? { 'retry-after': '45' } : {}),
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the members in a table with their names, emails and roles in words', async () => {
    show();

    const rows = within(await table()).getAllByRole('row');
    expect(
      rows.map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent)),
    ).toEqual([
      ['Name', 'Email', 'Role', 'Change role'],
      [
        'Dana Admin',
        'dana@example.com',
        'Administrator',
        'You. Nobody changes their own role. You are also the only administrator, and the organization must keep one.',
      ],
      [
        'Avery Tier1',
        'avery@example.com',
        'Tier 1 agent',
        'New role for Avery Tier1Tier 1 agentTier 2 agentManagerAdministratorChange roleChoose another role first.',
      ],
      [
        'Casey Manager',
        'casey@example.com',
        'Manager',
        'New role for Casey ManagerTier 1 agentTier 2 agentManagerAdministratorChange roleChoose another role first.',
      ],
    ]);
  });

  it('scrolls the members sideways inside a named region the keyboard can reach', async () => {
    show();
    const members = await table();

    const region = screen.getByRole('region', { name: 'Members and their roles' });
    expect(region).toContainElement(members);
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('overflow-x-auto');
  });

  it('says what each role can do on the same page', async () => {
    show();

    expect(await screen.findByRole('table', { name: 'What each role can do' })).toBeInTheDocument();
  });

  it('offers no role change on the signed-in administrator’s own row', async () => {
    show();

    const own = await rowOf('Dana Admin');
    expect(within(own).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(own).queryByRole('button')).not.toBeInTheDocument();
    expect(own).toHaveTextContent('Nobody changes their own role.');
  });

  it('says that an administrator is the only one, and only while that is so', async () => {
    const second = memberOf('Erin Admin', 'admin');
    server.members = () => [200, { members: [ADMIN, second, AVERY] }];
    show();

    const own = await rowOf('Dana Admin');
    expect(own).toHaveTextContent('You. Nobody changes their own role.');
    expect(own).not.toHaveTextContent('only administrator');
  });

  it('refuses in words to take the role from the only administrator', async () => {
    server.members = () => [200, { members: [memberOf('Erin Admin', 'admin'), AVERY] }];
    const user = show();

    await user.selectOptions(await screen.findByLabelText('New role for Erin Admin'), 'Manager');
    const button = screen.getByRole('button', { name: 'Change role: Erin Admin' });
    expect(button).toHaveAccessibleDescription(
      'The only administrator. The organization must keep one.',
    );
    await user.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the members as cards on a narrow screen, with the same change', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const user = show();

    const cards = await screen.findByRole('list', { name: 'Members and their roles' });
    expect(screen.queryByRole('table')).toBeNull();
    const [, avery] = within(cards).getAllByRole('listitem');
    expect(avery).toHaveTextContent(/^Avery Tier1avery@example\.comTier 1 agent/);
    await ask(user, 'Avery Tier1', 'Manager');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps the change button off until another role is chosen', async () => {
    const user = show();

    const button = await screen.findByRole('button', { name: 'Change role: Avery Tier1' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('Choose another role first.');
    await user.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.selectOptions(screen.getByLabelText('New role for Avery Tier1'), 'Tier 2 agent');
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).toHaveAccessibleDescription('');
  });

  it('asks once, naming the member and the old and new role, and sends only after the confirmation', async () => {
    server.change = () => [200, { member: { ...AVERY, role: 'tier2' } }];
    const user = show();

    await ask(user, 'Avery Tier1', 'Tier 2 agent');

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Change Avery Tier1 from Tier 1 agent to Tier 2 agent? The new role applies from their next request.',
    );
    expect(changes()).toEqual([]);
    await confirmChange(user);
    await announced(
      'Changed. Avery Tier1 is now Tier 2 agent. The new role applies from their next request.',
    );
    expect(changes()).toEqual([
      { method: 'PATCH', path: `/api/v1/members/${AVERY.id}`, body: { role: 'tier2' } },
    ]);
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const user = show();

    await ask(user, 'Avery Tier1', 'Manager');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('sends one request for two fast confirmations', async () => {
    server.change = () => [200, { member: { ...AVERY, role: 'tier2' } }];
    const user = show();
    await ask(user, 'Avery Tier1', 'Tier 2 agent');
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Change role' });

    act(() => {
      confirm.click();
      confirm.click();
    });

    await announced('Changed.');
    expect(changes()).toHaveLength(1);
  });

  it('disables every change while one is in flight, then reads the list again', async () => {
    let answer: (value: Answer) => void = () => undefined;
    server.change = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    const user = show();

    await ask(user, 'Avery Tier1', 'Tier 2 agent');
    await confirmChange(user);

    await announced('Sending the role change…');
    expect(result()).not.toHaveTextContent('Information');
    const row = within(await rowOf('Avery Tier1'));
    const pending = row.getByRole('button', { name: 'Changing…' });
    expect(pending).toHaveAttribute('aria-busy', 'true');
    expect(pending).toHaveAccessibleDescription('');
    expect(row.getByLabelText('New role for Avery Tier1')).toBeDisabled();
    expect(row.getByLabelText('New role for Avery Tier1')).toHaveDisplayValue('Tier 2 agent');
    await user.selectOptions(screen.getByLabelText('New role for Casey Manager'), 'Tier 1 agent');
    const other = screen.getByRole('button', { name: 'Change role: Casey Manager' });
    expect(other).toHaveAccessibleDescription('Wait for the answer to the last change.');
    await user.click(other);
    expect(screen.queryByRole('dialog')).toBeNull();
    const before = reads().length;
    server.members = () => [200, { members: [ADMIN, { ...AVERY, role: 'tier2' }, CASEY] }];
    answer([200, { member: { ...AVERY, role: 'tier2' } }]);

    await announced('Changed.');
    await waitFor(() => {
      expect(reads().length).toBeGreaterThan(before);
    });
    expect(await rowOf('Avery Tier1')).toHaveTextContent('Tier 2 agent');
    expect(changes()).toHaveLength(1);
  });

  it.each<[string, Answer, string]>([
    ['400', refused(400, 'validation_failed'), 'Not changed: the server did not accept this role.'],
    ['403', refused(403, 'forbidden'), 'Not changed: your role cannot change roles.'],
    [
      '403 for a refused CSRF token',
      refused(
        403,
        'forbidden',
        'The request could not be verified. Reload the page and try again.',
      ),
      'Not changed: this page is out of date. Reload the page, then try again.',
    ],
    ['404', refused(404, 'not_found'), 'Not changed: this member is not in your organization.'],
    [
      '409 for the last admin',
      refused(409, 'conflict', 'The organization must keep at least one admin'),
      'Not changed: The organization must keep at least one admin.',
    ],
    [
      '409 for one’s own role',
      refused(409, 'conflict', 'You cannot change your own role'),
      'Not changed: You cannot change your own role.',
    ],
    ['401', refused(401, 'unauthenticated'), 'Not changed: you are signed out.'],
    [
      '429',
      refused(429, 'too_many_requests'),
      'Not changed: too many role changes in a short time. Try again in 45 seconds.',
    ],
    [
      '500',
      refused(500, 'internal_error'),
      'The server could not answer, so it is not known whether the role was changed.',
    ],
  ])('says what a %s means and never claims a change', async (_case, response, text) => {
    server.change = () => response;
    const user = show();

    await ask(user, 'Casey Manager', 'Administrator');
    await confirmChange(user);

    await announced(text);
    expect(result()).not.toHaveTextContent('Changed.');
    expect(result()).not.toHaveTextContent('is now');
  });

  it('says that the answer is not known when the request does not reach the server', async () => {
    server.change = () => Promise.reject(new TypeError('Failed to fetch'));
    const user = show();

    await ask(user, 'Avery Tier1', 'Manager');
    await confirmChange(user);

    await announced(
      'The server could not answer, so it is not known whether the role was changed.',
    );
  });

  it('works with the keyboard alone', async () => {
    server.change = () => [200, { member: { ...AVERY, role: 'manager' } }];
    const user = show();

    const select = await screen.findByLabelText('New role for Avery Tier1');
    select.focus();
    await user.selectOptions(select, 'Manager');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Change role: Avery Tier1' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }),
    ).toHaveFocus();
    await user.tab();
    await user.keyboard('{Enter}');

    await announced('Changed. Avery Tier1 is now Manager.');
    expect(result()).toHaveFocus();
  });

  it.each(['tier1', 'tier2', 'manager'] as const)(
    'tells a %s opening the page directly that members are not available for the role',
    async (role) => {
      server.me = { userId: AVERY.userId, role };
      server.members = () => refused(403, 'forbidden');
      show();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Members are not available for your role.',
      );
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    },
  );

  it('says when the person is signed out', async () => {
    server.members = () => refused(401, 'unauthenticated');
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent('You are signed out.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says it is loading until the list arrives', async () => {
    let answer: (value: Answer) => void = () => undefined;
    server.members = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    show();

    expect(await screen.findByText('Loading members…')).toBeInTheDocument();
    answer([200, { members: [ADMIN] }]);
    await table();
  });

  it('announces that it is loading', () => {
    show();

    expect(screen.getByRole('status')).toHaveTextContent('Loading members…');
  });

  it('shows bars while it loads, which a screen reader does not hear', () => {
    show();

    expect(screen.getByRole('status').nextElementSibling).toHaveAttribute('aria-hidden', 'true');
  });

  it('shows what it knows at once: the heading, and what each role may do', () => {
    show();

    expect(screen.getByRole('heading', { name: 'Members' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'What each role can do' })).toBeInTheDocument();
  });

  describe('a later read that fails', () => {
    const words = 'Warning: The list could not be refreshed, so it may be out of date.';
    const readAgain = async () => {
      sent.length = 0;
      await act(() => client.invalidateQueries());
    };
    const clickTwice = () => {
      const button = screen.getByRole('button', { name: 'Try again' });
      act(() => {
        button.click();
        button.click();
      });
    };

    it('keeps the members when only the signed-in person could not be read (B129)', async () => {
      const user = show();
      await user.selectOptions(await screen.findByLabelText('New role for Avery Tier1'), 'Manager');
      server.meStatus = 500;
      await readAgain();

      expect(await screen.findByRole('alert')).toHaveTextContent(words);
      expect(within(await table()).getAllByRole('rowheader')).toHaveLength(3);
      expect(screen.getByLabelText('New role for Avery Tier1')).toHaveValue('manager');

      server.meStatus = 200;
      sent.length = 0;
      clickTwice();
      await waitFor(() => {
        expect(screen.queryByRole('alert')).toBeNull();
      });
      expect(sent.map(({ path }) => path)).toEqual(['/api/v1/me']);
      expect(screen.getByLabelText('New role for Avery Tier1')).toHaveValue('manager');
    });

    it('keeps the members when they could not be read, and reads only them again', async () => {
      show();
      await table();
      server.members = () => refused(500, 'internal_error');
      await readAgain();
      expect(await screen.findByRole('alert')).toHaveTextContent(words);
      expect(await table()).toBeInTheDocument();

      server.members = () => [200, { members: [ADMIN] }];
      sent.length = 0;
      clickTwice();
      await waitFor(() => {
        expect(screen.queryByRole('alert')).toBeNull();
      });
      expect(sent.map(({ path }) => path)).toEqual(['/api/v1/members']);
      expect(within(await table()).getAllByRole('rowheader')).toHaveLength(1);
    });

    it('takes the members off the page once the server refuses them', async () => {
      show();
      await table();
      server.members = () => refused(403, 'forbidden');
      await readAgain();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Members are not available for your role.',
      );
      expect(screen.queryByText('Avery Tier1')).toBeNull();
    });
  });

  describe('after a failed first load', () => {
    const again = () => screen.findByRole('button', { name: 'Try again' });

    it('reads the members again when asked, keeps the focus and moves it to the result', async () => {
      server.members = () => refused(500, 'internal_error');
      const user = show();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The members could not be loaded.',
      );
      let answer: (value: Answer) => void = () => undefined;
      server.members = () =>
        new Promise((resolve) => {
          answer = resolve;
        });
      sent.length = 0;

      await user.click(await again());

      const loading = await screen.findByText('Loading members…');
      expect(loading).toHaveAttribute('role', 'status');
      expect(loading.parentElement).toHaveFocus();
      expect(sent.map(({ path }) => path)).toEqual(['/api/v1/members']);
      answer([200, { members: [ADMIN, AVERY] }]);

      expect(await table()).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Members' })).toHaveFocus();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('reads the signed-in person again when only that failed', async () => {
      server.meStatus = 500;
      const user = show();
      await again();
      server.meStatus = 200;
      sent.length = 0;

      await user.click(await again());

      expect(await table()).toBeInTheDocument();
      expect(sent.map(({ path }) => path).slice(0, 1)).toEqual(['/api/v1/me']);
      expect(reads()).toEqual([]);
    });

    it('says so again after a second failure, and the button is the next stop', async () => {
      server.members = () => refused(500, 'internal_error');
      const user = show();
      await user.click(await again());

      await waitFor(() => {
        expect(reads()).toHaveLength(2);
      });
      const button = await again();
      expect(document.body).not.toHaveFocus();
      await user.tab();
      expect(button).toHaveFocus();
    });

    it('leaves the focus where the person moved it in the meantime', async () => {
      server.members = () => refused(500, 'internal_error');
      const user = show();
      const elsewhere = document.createElement('button');
      document.body.append(elsewhere);
      const button = await again();
      let answer: (value: Answer) => void = () => undefined;
      server.members = () =>
        new Promise((resolve) => {
          answer = resolve;
        });
      await user.click(button);
      await screen.findByText('Loading members…');
      act(() => {
        elsewhere.focus();
      });
      answer([200, { members: [ADMIN] }]);

      await table();
      expect(elsewhere).toHaveFocus();
      elsewhere.remove();
    });

    it('takes no focus on a first load that works', async () => {
      show();

      await table();
      expect(document.body).toHaveFocus();
    });

    it.each([
      [401, 'unauthenticated'],
      [403, 'forbidden'],
      [404, 'not_found'],
    ])('offers no second try after a %i', async (status, code) => {
      server.members = () => refused(status, code);
      show();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
  });
});
