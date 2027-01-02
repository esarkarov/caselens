import type { Role, UsageResponse, UsageRow } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { addDays } from '../utils/utc-day';
import { UsageReport } from './usage-report';

type Answer = readonly [status: number, body: unknown];

const NOW = new Date('2026-12-17T12:00:00.000Z');

const refused = (
  status: number,
  code: string,
  issues?: { path: string; message: string }[],
): Answer => [
  status,
  { error: { code, message: 'Internal detail', requestId: 'r', ...(issues ? { issues } : {}) } },
];

const usageRow = (patch: Partial<UsageRow>): UsageRow => ({
  userId: globalThis.crypto.randomUUID(),
  name: 'Avery Tier1',
  day: '2026-12-15',
  runs: 2,
  inputTokens: 1_250,
  outputTokens: 300,
  costMicros: 4_500,
  ...patch,
});

const answerOf = (rows: readonly UsageRow[], totals: UsageResponse['totals']): Answer => [
  200,
  { rows, totals },
];

const AVERY = usageRow({});
const BLAIR = usageRow({
  name: 'Blair Tier2',
  day: '2026-12-16',
  runs: 1,
  inputTokens: 10,
  outputTokens: 5,
  costMicros: null,
});

const org = globalThis.crypto.randomUUID();
const server: { role: Role; usage: (search: URLSearchParams) => Answer | Promise<Answer> } = {
  role: 'manager',
  usage: () => answerOf([], { runs: 0, inputTokens: 0, outputTokens: 0, costMicros: 0 }),
};
const searches: Record<string, string>[] = [];

function show() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <UsageReport />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const status = () => screen.getByRole('status', { name: 'Usage' });
const table = () => screen.findByRole('table', { name: 'Usage per person and UTC day' });
const cellsOf = (row: HTMLElement) =>
  Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent);

describe('UsageReport', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    searches.length = 0;
    server.role = 'manager';
    server.usage = () =>
      answerOf([AVERY, BLAIR], {
        runs: 3,
        inputTokens: 1_260,
        outputTokens: 305,
        costMicros: null,
      });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        const { pathname, searchParams } = new URL(input.url);
        let answer: Answer;
        if (pathname === '/api/v1/me') {
          answer = [
            200,
            {
              principal: {
                userId: globalThis.crypto.randomUUID(),
                organizationId: org,
                role: server.role,
              },
              organization: { id: org, name: 'Harbor Goods', slug: 'harbor' },
            },
          ];
        } else if (pathname === '/api/v1/usage') {
          searches.push(Object.fromEntries(searchParams));
          answer = await server.usage(searchParams);
        } else {
          throw new TypeError(`Unexpected request: ${pathname}`);
        }
        return new Response(JSON.stringify(answer[1]), {
          status: answer[0],
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('asks for the last seven UTC days, sending the day after the last as the end', async () => {
    show();

    await table();
    expect(searches).toEqual([{ from: '2026-12-11', to: '2026-12-18' }]);
    expect(screen.getByLabelText('First day (UTC)')).toHaveValue('2026-12-11');
    expect(screen.getByLabelText('Last day (UTC, included)')).toHaveValue('2026-12-17');
  });

  it('shows a manager the organization rows and totals exactly as the server sent them', async () => {
    show();

    const rows = within(await table()).getAllByRole('row');
    expect(rows.map(cellsOf)).toEqual([
      ['Day (UTC)', 'Person', 'Runs', 'Input tokens', 'Output tokens', 'Estimated cost'],
      ['15 Dec 2026', 'Avery Tier1', '2', '1,250', '300', 'less than 0.01 USD'],
      ['16 Dec 2026', 'Blair Tier2', '1', '10', '5', 'Not complete'],
      ['Total', '3', '1,260', '305', 'Not complete'],
    ]);
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(Array.from(summary.querySelectorAll('dd'), (value) => value.textContent)).toEqual([
      '3',
      '1,260',
      '305',
      'Not complete',
    ]);
    expect(
      await screen.findByText('Organization usage: the runs every member started.'),
    ).toBeInTheDocument();
    expect(status()).toHaveTextContent(
      '2 rows for the runs started from 11 Dec 2026 to 17 Dec 2026, both included, oldest day first. Every row of these days is shown.',
    );
    expect(
      screen.getByText(
        /^“Not complete”: at least one run has no recorded cost\. The server does not say how many/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Days are UTC days/)).toBeInTheDocument();
  });

  it('says how many runs were test runs or have no cost, in the summary and in short in the rows', async () => {
    const testRun = usageRow({ costMicros: 0, runsWithoutCost: 0, testRuns: 2 });
    const unknown = usageRow({ ...BLAIR, day: testRun.day, runsWithoutCost: 1, testRuns: 0 });
    server.usage = () =>
      answerOf([testRun, unknown], {
        runs: 3,
        inputTokens: 1_260,
        outputTokens: 305,
        costMicros: null,
        runsWithoutCost: 1,
        testRuns: 2,
      });
    show();

    const rows = within(await table()).getAllByRole('row');
    expect(rows.slice(1).map((row) => cellsOf(row).at(-1))).toEqual([
      '0.00 USD (test)',
      'Not complete (1 of 1)',
      'Not complete (1 of 3)',
      'Not complete (1 of 3)',
    ]);
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(summary.querySelector('div:last-child > dd')).toHaveTextContent(
      /^Not complete: 1 of 3 runs has no recorded cost$/,
    );
    expect(within(summary).getByText('2 of 3 runs were test runs.')).toBeInTheDocument();
    expect(screen.queryByText(/The server does not say how many/)).not.toBeInTheDocument();
  });

  it('says that no model was called when every run was a test run', async () => {
    const only = { ...AVERY, costMicros: 0, runsWithoutCost: 0, testRuns: 2 };
    server.usage = () =>
      answerOf([only], {
        runs: 2,
        inputTokens: 1_250,
        outputTokens: 300,
        costMicros: 0,
        runsWithoutCost: 0,
        testRuns: 2,
      });
    show();

    const summary = await screen.findByRole('region', { name: 'Summary' });
    expect(summary.querySelector('div:last-child > dd')).toHaveTextContent(
      /^0\.00 USD \(test runs, no model was called\)$/,
    );
    expect(summary).not.toHaveTextContent('2 of 2');
  });

  it('sums up the period from the totals of the server', async () => {
    server.usage = () =>
      answerOf([AVERY], {
        runs: 1_002,
        inputTokens: 9_007_199_254_740_991,
        outputTokens: 0,
        costMicros: 128_052,
      });
    show();

    const summary = await screen.findByRole('region', { name: 'Summary' });
    expect(summary).toHaveTextContent(
      'For the runs started from 11 Dec 2026 to 17 Dec 2026, both included.',
    );
    expect(Array.from(summary.querySelectorAll('dd'), (value) => value.textContent)).toEqual([
      '1,002',
      '9,007,199,254,740,991',
      '0',
      '0.13 USD',
    ]);
    expect(
      screen.getByText(/^The cost is an estimate in US dollars.*The bill of the model provider/),
    ).toBeInTheDocument();
  });

  it('adds a day total where a day has several people, from the integers', async () => {
    const small = Array.from({ length: 40 }, (_, index) =>
      usageRow({ name: `Agent ${String(index)}`, costMicros: 4_000 }),
    );
    server.usage = () =>
      answerOf([...small, usageRow({ day: '2026-12-16', costMicros: 50_000 })], {
        runs: 82,
        inputTokens: 51_250,
        outputTokens: 12_300,
        costMicros: 210_000,
      });
    show();

    const totals = within(await table()).getAllByRole('row', { name: /Day total/ });
    expect(totals.map(cellsOf)).toEqual([
      ['15 Dec 2026', 'Day total', '80', '50,000', '12,000', '0.16 USD'],
    ]);
    expect(
      screen.getByRole('img', { name: /Highest: 0\.16 USD on 15 Dec 2026\./ }),
    ).toBeInTheDocument();
  });

  it('shows the same rows as a list on a narrow screen', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    show();

    const list = await screen.findByRole('list', { name: 'Usage per person and UTC day' });
    expect(screen.queryByRole('table')).toBeNull();
    const [first] = within(list).getAllByRole('listitem');
    expect(first).toHaveTextContent(
      'Avery Tier115 Dec 2026Runs2Input tokens1,250Output tokens300Estimated costless than 0.01 USD',
    );
  });

  it.each([['tier1'], ['tier2']] as const)(
    'tells a %s that the rows are their own',
    async (role) => {
      server.role = role;
      server.usage = () =>
        answerOf([AVERY], { runs: 2, inputTokens: 1_250, outputTokens: 300, costMicros: 4_500 });
      show();

      await table();
      expect(await screen.findByText('Your usage: the runs you started.')).toBeInTheDocument();
      expect(screen.queryByText(/has no recorded cost/)).not.toBeInTheDocument();
    },
  );

  it('tells an admin that they see counts and costs only', async () => {
    server.role = 'admin';
    show();

    await table();
    expect(
      await screen.findByText(/Administrators see counts and costs only, never case content/),
    ).toBeInTheDocument();
  });

  it('says so when no run was started in the days chosen, and shows no table', async () => {
    server.usage = () => answerOf([], { runs: 0, inputTokens: 0, outputTokens: 0, costMicros: 0 });
    show();

    await waitFor(() => {
      expect(status()).toHaveTextContent(
        'No run was started from 11 Dec 2026 to 17 Dec 2026, both included.',
      );
    });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says it is loading until the server answers', async () => {
    let answer: (value: Answer) => void = () => undefined;
    server.usage = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    show();

    expect(status()).toHaveTextContent('Loading usage…');
    await waitFor(() => {
      expect(searches).toHaveLength(1);
    });
    const bars = status().nextElementSibling;
    expect(bars).toHaveAttribute('aria-hidden', 'true');
    const scope = await screen.findByText(/the runs (you|every member) started/);
    // Room for two lines on a phone, so that the sentence moves nothing when it comes.
    expect(scope.parentElement).toHaveClass('max-[480px]:min-h-[2lh]');
    expect(bars).toBeInTheDocument();
    answer(
      answerOf([AVERY], { runs: 2, inputTokens: 1_250, outputTokens: 300, costMicros: 4_500 }),
    );
    await table();
    expect(bars).not.toBeInTheDocument();
  });

  it('shows a 403 as not available for the role, never as an empty table', async () => {
    server.usage = () => refused(403, 'forbidden');
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Usage is not available for your role.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(/No run was started/)).not.toBeInTheDocument();
  });

  it('shows the reason the server gives for refusing the days', async () => {
    server.usage = () =>
      refused(400, 'validation_failed', [
        { path: '/from', message: 'The range holds more than 5,000 rows; choose fewer days' },
      ]);
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The range holds more than 5,000 rows; choose fewer days',
    );
    expect(status()).toBeEmptyDOMElement();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it.each([
    [404, 'not_found', 'That page does not exist.'],
    [401, 'unauthenticated', 'You are signed out.'],
    [500, 'internal_error', 'The usage could not be loaded.'],
  ])('explains a %s and shows no table', async (code, name, words) => {
    server.usage = () => refused(code, name);
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  describe('after a failed load', () => {
    const again = () => screen.findByRole('button', { name: 'Try again' });

    async function choose(user: ReturnType<typeof userEvent.setup>, from: string, through: string) {
      fireEvent.change(screen.getByLabelText('First day (UTC)'), { target: { value: from } });
      fireEvent.change(screen.getByLabelText('Last day (UTC, included)'), {
        target: { value: through },
      });
      await user.click(screen.getByRole('button', { name: 'Show usage' }));
    }

    it('reads the same days again when asked, with the focus on the status', async () => {
      const user = show();
      await table();
      server.usage = () => refused(500, 'internal_error');
      await choose(user, '2026-11-01', '2026-11-30');
      const button = await again();
      let answer: (value: Answer) => void = () => undefined;
      server.usage = () =>
        new Promise((resolve) => {
          answer = resolve;
        });
      searches.length = 0;

      await user.click(button);

      await waitFor(() => {
        expect(status()).toHaveTextContent('Loading usage…');
      });
      expect(status()).toHaveFocus();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(searches).toEqual([{ from: '2026-11-01', to: '2026-12-01' }]);
      answer(
        answerOf([AVERY], { runs: 2, inputTokens: 1_250, outputTokens: 300, costMicros: 4_500 }),
      );

      await table();
      expect(status()).toHaveFocus();
      expect(status()).toHaveTextContent('from 1 Nov 2026 to 30 Nov 2026, both included');
      expect(screen.getByLabelText('First day (UTC)')).toHaveValue('2026-11-01');
      expect(screen.getByLabelText('Last day (UTC, included)')).toHaveValue('2026-11-30');
    });

    it('keeps days that were read before, and announces a second failure of them', async () => {
      const words = 'The usage could not be refreshed, so these numbers may be out of date.';
      const user = show();
      await table();
      await choose(user, '2026-11-01', '2026-11-30');
      await table();
      server.usage = () => refused(500, 'internal_error');
      await choose(user, '2026-12-11', '2026-12-17');
      const button = await again();
      expect(screen.getByRole('alert')).toHaveTextContent(words);
      expect(await table()).toBeInTheDocument();
      let answer: (value: Answer) => void = () => undefined;
      server.usage = () =>
        new Promise((resolve) => {
          answer = resolve;
        });
      searches.length = 0;

      await user.dblClick(button);

      expect(button).toHaveTextContent('Trying again…');
      expect(button).toHaveFocus();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(await table()).toBeInTheDocument();
      expect(searches).toEqual([{ from: '2026-12-11', to: '2026-12-18' }]);
      answer(refused(500, 'internal_error'));
      expect(await screen.findByRole('alert')).toHaveTextContent(words);
      expect(status()).toHaveTextContent('from 11 Dec 2026 to 17 Dec 2026, both included');
    });

    it('takes the numbers off the page once the server refuses them', async () => {
      const user = show();
      await table();
      await choose(user, '2026-11-01', '2026-11-30');
      await table();
      server.usage = () => refused(403, 'forbidden');
      await choose(user, '2026-12-11', '2026-12-17');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Usage is not available for your role.',
      );
      expect(screen.queryByRole('table')).toBeNull();
    });

    it.each([
      [400, 'validation_failed'],
      [401, 'unauthenticated'],
      [403, 'forbidden'],
      [404, 'not_found'],
    ])('offers no second try after a %i', async (code, name) => {
      server.usage = () => refused(code, name);
      show();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
  });

  it('asks again for the days chosen, with the keyboard, and moves focus to the answer', async () => {
    const user = show();
    await table();

    fireEvent.change(screen.getByLabelText('First day (UTC)'), {
      target: { value: '2026-11-01' },
    });
    fireEvent.change(screen.getByLabelText('Last day (UTC, included)'), {
      target: { value: '2026-11-30' },
    });
    screen.getByRole('button', { name: 'Show usage' }).focus();
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(searches.at(-1)).toEqual({ from: '2026-11-01', to: '2026-12-01' });
    });
    expect(status()).toHaveFocus();
    await waitFor(() => {
      expect(status()).toHaveTextContent('from 1 Nov 2026 to 30 Nov 2026, both included');
    });
  });

  it.each([
    ['2026-12-10', '2026-12-01', 'The last day must be the first day or later.'],
    ['2026-01-01', '2026-12-01', 'Choose at most 92 days.'],
  ])('sends nothing for %s to %s and says why', async (from, through, problem) => {
    const user = show();
    await table();

    fireEvent.change(screen.getByLabelText('First day (UTC)'), { target: { value: from } });
    fireEvent.change(screen.getByLabelText('Last day (UTC, included)'), {
      target: { value: through },
    });
    await user.click(screen.getByRole('button', { name: 'Show usage' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(problem);
    expect(screen.getByLabelText('First day (UTC)')).toHaveAccessibleDescription(problem);
    expect(searches).toHaveLength(1);
  });

  it('keeps one message for both fields until the next submit, and keeps what was typed', async () => {
    const user = show();
    await table();
    const first = screen.getByLabelText('First day (UTC)');
    const last = screen.getByLabelText('Last day (UTC, included)');
    const submit = screen.getByRole('button', { name: 'Show usage' });

    fireEvent.change(first, { target: { value: '' } });
    fireEvent.change(last, { target: { value: '' } });
    await user.click(submit);
    expect((await screen.findByRole('alert')).textContent).toBe('Enter both days.');
    expect(first).toHaveAccessibleDescription('Enter both days.');
    expect(last).toHaveAccessibleDescription('Enter both days.');

    fireEvent.change(first, { target: { value: '2026-12-05' } });
    fireEvent.change(last, { target: { value: '2026-12-01' } });
    expect(screen.getByRole('alert').textContent).toBe('Enter both days.');
    await user.click(submit);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(
        'The last day must be the first day or later.',
      );
    });
    expect(first).toHaveValue('2026-12-05');
    expect(last).toHaveValue('2026-12-01');

    fireEvent.change(last, { target: { value: '2026-12-06' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(searches).toHaveLength(1);
    await user.click(submit);
    await waitFor(() => {
      expect(searches.at(-1)).toEqual({ from: '2026-12-05', to: '2026-12-07' });
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(first).not.toHaveAccessibleDescription();
  });

  it.each([
    ['', '', 'First day (UTC)', ['true', 'true']],
    ['', '2026-12-01', 'First day (UTC)', ['true', null]],
    ['2026-12-01', '', 'Last day (UTC, included)', [null, 'true']],
    ['2026-12-10', '2026-12-01', 'Last day (UTC, included)', [null, 'true']],
    ['2026-01-01', '2026-12-01', 'Last day (UTC, included)', [null, 'true']],
  ])(
    'marks what is wrong with "%s" to "%s" and focuses %s',
    async (from, through, wrong, marks) => {
      const user = show();
      await table();
      const first = screen.getByLabelText('First day (UTC)');
      const last = screen.getByLabelText('Last day (UTC, included)');
      const marked = () => [first, last].map((field) => field.getAttribute('aria-invalid'));
      expect(marked()).toEqual([null, null]);

      fireEvent.change(first, { target: { value: from } });
      fireEvent.change(last, { target: { value: through } });
      await user.click(screen.getByRole('button', { name: 'Show usage' }));

      await waitFor(() => {
        expect(screen.getByLabelText(wrong)).toHaveFocus();
      });
      expect(marked()).toEqual(marks);
    },
  );

  it('asks nothing again for the days that are already shown', async () => {
    const user = show();
    await table();

    await user.dblClick(screen.getByRole('button', { name: 'Show usage' }));

    await waitFor(() => {
      expect(status()).toHaveFocus();
    });
    expect(searches).toHaveLength(1);
  });

  it.each([
    ['2026-12-17T23:59:59.999Z', '2026-12-18T00:00:00.000Z', '2026-12-12', '2026-12-18'],
    ['2026-12-18T00:00:00.000Z', '2026-12-17T23:59:59.999Z', '2026-12-11', '2026-12-17'],
    ['2026-12-17T23:59:59.999Z', '2026-12-17T23:59:59.999Z', '2026-12-11', '2026-12-17'],
    ['2026-12-18T00:00:00.000Z', '2026-12-18T00:00:00.000Z', '2026-12-12', '2026-12-18'],
  ])(
    'hydrates a server render at %s in a browser at %s without a mismatch',
    async (serverTime, browserTime, from, through) => {
      const tree = (
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <UsageReport />
        </QueryClientProvider>
      );
      const serverHtmlAt = (time: string) => {
        vi.setSystemTime(new Date(time));
        return renderToString(tree);
      };
      const htmlAtBrowserTime = serverHtmlAt(browserTime);
      const html = serverHtmlAt(serverTime);
      const container = document.createElement('div');
      container.innerHTML = html;
      document.body.append(container);
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const recoverable = vi.fn();

      vi.setSystemTime(new Date(browserTime));
      const root = await act(() =>
        hydrateRoot(container, tree, { onRecoverableError: recoverable }),
      );
      onTestFinished(() => {
        act(() => {
          root.unmount();
        });
        container.remove();
        errors.mockRestore();
      });

      expect(html).toBe(htmlAtBrowserTime);
      expect(html).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(html).toContain('Loading usage…');
      expect(await screen.findByLabelText('First day (UTC)')).toHaveValue(from);
      expect(screen.getByLabelText('Last day (UTC, included)')).toHaveValue(through);
      await table();
      expect(searches).toEqual([{ from, to: addDays(through, 1) }]);
      expect(recoverable).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
    },
  );
});
