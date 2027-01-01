import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeEventSource, caseId, caseRecord, snapshot } from '../testing/fake-event-source';
import { CaseWorkspace } from './case-workspace';

const server: { caseAnswer: [number, unknown] } = { caseAnswer: [200, caseRecord] };
const refused = (code: string) => ({ error: { code, message: 'no', requestId: 'r' } });

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CaseWorkspace caseId={caseId} />
    </QueryClientProvider>,
  );
  return { client, user: userEvent.setup() };
}

describe('CaseWorkspace', () => {
  beforeEach(() => {
    server.caseAnswer = [200, caseRecord];
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        const path = new URL(request.url).pathname;
        const [status, body]: [number, unknown] = path.endsWith('/snapshot')
          ? [200, snapshot(0)]
          : path.endsWith('/session')
            ? [200, { session: snapshot(0).session }]
            : path.endsWith('/actions')
              ? [200, { surfaceRev: null, offers: [], actions: [] }]
              : path.endsWith('/policies')
                ? [200, { items: [] }]
                : path.endsWith('/me')
                  ? [500, refused('internal_error')]
                  : server.caseAnswer;
        return Promise.resolve(
          new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws the panes from the first frame and names the case, its type and its status', async () => {
    show();
    expect(screen.getByRole('region', { name: 'Record' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Case');

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'HG-1002: Where is my lamp?',
      );
    });
    expect(screen.getByText('HG-1002:')).toHaveClass('whitespace-nowrap');
    expect(screen.getByText('Late delivery, open')).toBeInTheDocument();
    expect(await screen.findByRole('status', { name: 'Run status' })).toHaveTextContent(
      'No investigation yet',
    );
  });

  it('keeps the typed question when a background refresh of the case fails', async () => {
    const { client, user } = show();
    const field = await screen.findByLabelText('Question for the agent');
    await user.type(field, 'Why?');

    server.caseAnswer = [500, refused('internal_error')];
    await act(() => client.invalidateQueries());

    expect(screen.getByLabelText('Question for the agent')).toBe(field);
    expect(field).toHaveValue('Why?');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Warning: The case could not be refreshed, so its details may be out of date.',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Where is my lamp?');

    server.caseAnswer = [200, caseRecord];
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(field).toHaveValue('Why?');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('has the shape of every pane while the case loads, and announces it once', async () => {
    show();

    expect(screen.getByRole('status')).toHaveTextContent('Loading the case…');
    expect(screen.queryByText('Loading…')).toBeNull();
    for (const name of ['Case view', 'Record', 'Activity']) {
      const region = screen.getByRole('region', { name });
      expect(region.querySelector('[aria-hidden=true] .bg-line')).not.toBeNull();
    }

    await screen.findByLabelText('Question for the agent');
    expect(screen.queryByText('Loading the case…')).toBeNull();
  });

  it('reads the case again when asked, with one request for two fast clicks', async () => {
    server.caseAnswer = [500, refused('internal_error')];
    show();
    const button = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('alert')).toHaveTextContent('The case could not be loaded.');
    const requests = vi.mocked(fetch);
    requests.mockClear();
    server.caseAnswer = [200, caseRecord];

    act(() => {
      button.click();
      button.click();
    });

    expect(await screen.findByLabelText('Question for the agent')).toBeInTheDocument();
    const paths = requests.mock.calls.map(
      ([request]) => new URL((request as Request).url).pathname,
    );
    expect(paths.filter((path) => path === `/api/v1/cases/${caseRecord.id}`)).toHaveLength(1);
  });

  it.each([
    [403, 'forbidden'],
    [404, 'not_found'],
  ])('takes the case off the page once the server answers %i', async (status, code) => {
    const { client } = show();
    await screen.findByLabelText('Question for the agent');

    server.caseAnswer = [status, refused(code)];
    await act(() => client.invalidateQueries());

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByLabelText('Question for the agent')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Record' })).toBeNull();
    expect(document.body).not.toHaveTextContent('lamp');
  });
});
