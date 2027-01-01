import {
  ActionRequest,
  Interaction,
  newId,
  type ActionRecord,
  type SessionActionsResponse,
  type Surface,
} from '@caselens/contracts';
import { createSurfaceStore } from '@caselens/renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionActionsQuery } from '@/entities/session';

import { sessionId, snapshot } from '../testing/fake-event-source';
import { unhandledDuring } from '../testing/unexpected-errors';
import type { BeforeRun } from './use-run-question';
import { useWorkspaceCommands } from './use-workspace-commands';

type Answer = readonly [number, unknown];

const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 5700, currency: 'EUR' },
} as const;

const view = (rev = 1, body = 'We refunded the order.'): Surface => ({
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev,
  root: 'root',
  elements: {
    root: { id: 'root', type: 'Stack', v: 1, props: {}, children: ['refund', 'note'] },
    refund: {
      id: 'refund',
      type: 'ApprovalCard',
      v: 1,
      props: { title: 'Refund', rationale: 'Late.', action: REFUND },
    },
    note: {
      id: 'note',
      type: 'DraftEditor',
      v: 1,
      props: { title: 'Note', action: { actionId: 'addNote', args: { body } } },
    },
  },
  state: {},
});

const record = (status: ActionRecord['status']): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...REFUND,
  status,
  summary: 'Refund 57.00 EUR on order HG-1002',
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: '2026-12-11T09:00:00.000Z',
  executedAt: null,
  denialReason: null,
  decisionReason: null,
  approval: null,
});

const actions: SessionActionsResponse = {
  surfaceRev: 1,
  offers: [
    {
      elementId: 'refund',
      ...REFUND,
      summary: 'Refund 57.00 EUR on order HG-1002',
      requiredRole: null,
      blocked: null,
    },
  ],
  actions: [],
};

const interaction = (patch: Partial<Interaction>): Interaction => ({
  surfaceId: 'case-view',
  rev: 1,
  elementId: 'note',
  event: 'submit',
  route: 'action',
  payload: null,
  clientEventId: globalThis.crypto.randomUUID(),
  ...patch,
});
/** Runs at once, without the confirmation that a reply and an approve have. */
const addNote = () => interaction({});
/** Nothing in these tests was changed by hand, so no run waits for a question. */
const startAtOnce: BeforeRun = (start) => {
  start();
};
const askAgent = (body = 'Shorter, please.') =>
  interaction({ event: 'revise', route: 'agent', payload: { body } });

const NO_ANSWER = () => Promise.reject(new TypeError('Failed to fetch'));
const refused = (status: number, code: string): Answer => [
  status,
  { error: { code, message: 'Refused', requestId: 'r' } },
];
const failed = (): Answer => [200, { action: record('failed') }];
const started = (): Answer => [
  202,
  {
    run: {
      id: newId('run'),
      sessionId,
      status: 'queued',
      phase: null,
      errorCode: null,
      startedAt: '2026-12-11T09:00:00.000Z',
      finishedAt: null,
    },
    messageId: newId('message'),
    duplicate: false,
  },
];

const requests: { readonly method: string; readonly path: string; readonly body: unknown }[] = [];
let answers: (() => Answer | Promise<Answer>)[] = [];
let readAnswer: (path: string) => Answer;

const posted = (suffix: string) =>
  requests.filter(({ method, path }) => method === 'POST' && path.endsWith(suffix));
const reads = (suffix: string) =>
  requests.filter(({ method, path }) => method === 'GET' && path.endsWith(suffix));
const keys = () => posted('/actions').map(({ body }) => ActionRequest.parse(body).idempotencyKey);
const eventIds = () =>
  posted('/interactions').map(({ body }) => Interaction.parse(body).clientEventId);

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionActionsQuery(sessionId).queryKey, actions);
  const store = createSurfaceStore(view());
  const commanded = vi.fn();
  const accepted = vi.fn();
  const { result, rerender } = renderHook(
    () => useWorkspaceCommands(sessionId, store, commanded, startAtOnce, accepted),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  const settled = (notices: number) =>
    waitFor(() => {
      expect(result.current.notice?.id).toBe(notices);
      expect(result.current.sending).toBe(false);
    });
  /** Runs one command and waits for its notice, the `notices`th of the hook. */
  const run = async (command: () => void, notices: number) => {
    act(command);
    await settled(notices);
  };
  const dispatch = (what: Interaction) => {
    result.current.commands.dispatch(what);
  };
  const rejectInPanel = async (reason: string, notices: number) => {
    act(() => {
      result.current.rejecting.requestReject(record('pending_approval'));
    });
    await run(() => {
      result.current.rejecting.confirmReject(reason);
    }, notices);
  };
  return { result, rerender, store, commanded, run, settled, dispatch, rejectInPanel };
}

const BROKEN = new Error('Broken');

beforeEach(() => {
  requests.length = 0;
  answers = [];
  readAnswer = (path) => [200, path.endsWith('/actions') ? actions : snapshot(1)];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const { pathname: path } = new URL(request.url);
      const text = await request.text();
      requests.push({
        method: request.method,
        path,
        body: text === '' ? null : (JSON.parse(text) as unknown),
      });
      const [status, body] =
        request.method === 'POST'
          ? await (answers.shift() ?? (() => refused(500, 'internal_error')))()
          : readAnswer(path);
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the idempotency key of an action', () => {
  it('stays for a retry of the same request, and is new for a changed one', async () => {
    const { result, store, run, dispatch } = setup();
    answers = [NO_ANSWER, NO_ANSWER, NO_ANSWER, NO_ANSWER];

    await run(() => {
      dispatch(addNote());
    }, 1);
    await run(() => {
      result.current.retry();
    }, 2);
    await run(() => {
      dispatch(addNote());
    }, 3);
    act(() => {
      store.replace(view(2, 'Another text.'));
    });
    await run(() => {
      dispatch(addNote());
    }, 4);

    const sent = keys();
    expect(sent).toHaveLength(4);
    expect(new Set(sent.slice(0, 3)).size).toBe(1);
    expect(sent[3]).not.toBe(sent[0]);
    expect(ActionRequest.parse(posted('/actions')[3]?.body)).toMatchObject({
      surfaceRev: 2,
      args: { body: 'Another text.' },
    });
  });
});

describe('the client event id', () => {
  it('of an agent card stays for a retry, and is new for another payload', async () => {
    const { result, run, dispatch } = setup();
    answers = [NO_ANSWER, NO_ANSWER, NO_ANSWER, started];
    const first = askAgent();
    const changed = askAgent('Longer, please.');

    await run(() => {
      dispatch(first);
    }, 1);
    await run(() => {
      result.current.retry();
    }, 2);
    await run(() => {
      dispatch(askAgent());
    }, 3);
    await run(() => {
      dispatch(changed);
    }, 4);

    expect(eventIds()).toEqual([
      first.clientEventId,
      first.clientEventId,
      first.clientEventId,
      changed.clientEventId,
    ]);
  });

  it('of a reject in the Record pane stays for a retry, and is new for another reason', async () => {
    const { result, run, rejectInPanel } = setup();
    answers = [NO_ANSWER, NO_ANSWER, NO_ANSWER, started];

    await rejectInPanel('Duplicate', 1);
    await run(() => {
      result.current.retry();
    }, 2);
    await rejectInPanel('Duplicate', 3);
    await rejectInPanel('Wrong order', 4);

    const sent = eventIds();
    expect(sent).toHaveLength(4);
    expect(new Set(sent.slice(0, 3)).size).toBe(1);
    expect(sent[3]).not.toBe(sent[0]);
  });
});

describe('two fast clicks', () => {
  it.each([
    ['an action', addNote, '/actions', failed],
    ['an agent card', askAgent, '/interactions', started],
  ] as const)('send one command for %s', async (_what, click, route, answer) => {
    const { run, dispatch } = setup();
    answers = [answer, answer];

    await run(() => {
      dispatch(click());
      dispatch(click());
    }, 2);

    expect(posted(route)).toHaveLength(1);
  });

  it('send one command for Approve in the dialog and for Retry', async () => {
    const { result, run, dispatch } = setup();
    answers = [NO_ANSWER, failed, failed];
    act(() => {
      dispatch(interaction({ elementId: 'refund', event: 'approve' }));
    });

    await run(() => {
      result.current.approving.confirmApprove();
      result.current.approving.confirmApprove();
    }, 1);
    expect(posted('/actions')).toHaveLength(1);
    await run(() => {
      result.current.retry();
      result.current.retry();
    }, 2);

    expect(posted('/actions')).toHaveLength(2);
  });
});

describe('a conflict', () => {
  it.each([
    ['an action', addNote, '/actions', '/snapshot', 'key_reused'],
    ['an agent card', askAgent, '/interactions', '/actions', 'stale'],
  ] as const)(
    'of %s reads once and never sends again',
    async (_what, click, route, otherRead, kind) => {
      const { result, run, dispatch } = setup();
      answers = [() => refused(409, 'conflict'), failed];

      await run(() => {
        dispatch(click());
      }, 1);

      expect(result.current.notice?.outcome.kind).toBe(kind);
      expect(posted(route)).toHaveLength(1);
      expect(reads(route === '/actions' ? '/actions' : '/snapshot')).toHaveLength(1);
      expect(reads(otherRead)).toEqual([]);
    },
  );

  it.each([
    ['an action', addNote, '/actions', 'key_reused', failed],
    ['an agent card', askAgent, '/interactions', 'agent_refused', started],
  ] as const)(
    'of %s frees the hook also when the second read fails',
    async (_what, click, route, kind, answer) => {
      const { result, commanded, run, dispatch } = setup();
      answers = [() => refused(409, 'conflict'), answer];
      readAnswer = () => refused(500, 'internal_error');

      await run(() => {
        dispatch(click());
      }, 1);

      expect(result.current.notice?.outcome.kind).toBe(kind);
      expect(result.current.retryable).toBe(false);
      expect(commanded).toHaveBeenCalledTimes(1);
      await run(() => {
        dispatch(click());
      }, 2);
      expect(posted(route)).toHaveLength(2);
    },
  );
});

describe('the reason of a reject that did not go through', () => {
  it('stays when the read after a conflict fails too, until the next command', async () => {
    const { result, rejectInPanel } = setup();
    answers = [() => refused(409, 'conflict'), started];
    readAnswer = () => refused(500, 'internal_error');

    await rejectInPanel('Wrong order', 1);
    expect(result.current.notice?.outcome.kind).toBe('agent_refused');
    expect(result.current.unsentReason).toBe('Wrong order');

    await rejectInPanel('Duplicate', 2);
    expect(result.current.notice?.outcome.kind).toBe('reject_recorded');
    expect(result.current.unsentReason).toBeNull();
  });
});

describe('the rejection of a proposal', () => {
  const declined = (): Answer => [200, { action: record('rejected') }];
  const rejectCard = () => interaction({ elementId: 'refund', event: 'reject', route: 'agent' });
  const allPosted = () => requests.filter(({ method }) => method === 'POST');

  it('blocks an action, an agent card and the reject of the panel while it waits', async () => {
    const late = Promise.withResolvers<Answer>();
    const { result, settled, dispatch } = setup();
    answers = [() => late.promise, failed, started, started];
    act(() => {
      dispatch(rejectCard());
    });
    act(() => {
      result.current.rejecting.confirmReject('Wrong order');
    });

    for (const [index, command] of [
      () => {
        dispatch(addNote());
      },
      () => {
        dispatch(askAgent());
      },
      () => {
        result.current.rejecting.requestReject(record('pending_approval'));
      },
    ].entries()) {
      act(command);
      expect(result.current.notice).toMatchObject({ id: index + 1, outcome: { kind: 'busy' } });
    }
    expect(result.current.rejecting.rejection?.source).toBe('card');
    late.resolve(declined());
    await settled(4);

    expect(result.current.notice?.outcome.kind).toBe('proposal_rejected');
    expect(allPosted()).toHaveLength(1);
    expect(posted('/actions/decline')).toHaveLength(1);
  });

  it('sends one request for two confirmations before React draws again', async () => {
    const { result, run, dispatch } = setup();
    answers = [declined, declined];
    act(() => {
      dispatch(rejectCard());
    });

    await run(() => {
      result.current.rejecting.confirmReject('Wrong order');
      result.current.rejecting.confirmReject('Wrong order');
    }, 1);

    expect(allPosted()).toHaveLength(1);
  });

  it.each([
    ['an action', addNote, failed, keys],
    ['an agent card', askAgent, started, eventIds],
  ] as const)(
    'leaves the retry of %s without an answer as it was',
    async (_what, click, answer, ids) => {
      const { result, run, dispatch } = setup();
      answers = [NO_ANSWER, declined, answer];
      await run(() => {
        dispatch(click());
      }, 1);
      act(() => {
        dispatch(rejectCard());
      });
      await run(() => {
        result.current.rejecting.confirmReject('Wrong order');
      }, 2);
      expect(result.current.notice?.outcome.kind).toBe('proposal_rejected');
      expect(result.current.retryable).toBe(true);

      await run(() => {
        result.current.retry();
      }, 3);

      expect(ids()).toHaveLength(2);
      expect(new Set(ids()).size).toBe(1);
    },
  );
});

describe('what `commanded` is told of a run', () => {
  it.each([
    ['an accepted agent card', askAgent, started, true],
    ['a refused agent card', askAgent, () => refused(403, 'forbidden'), false],
    ['an agent card without an answer', askAgent, NO_ANSWER, false],
    ['an answered action', addNote, failed, false],
    ['a refused action', addNote, () => refused(403, 'forbidden'), false],
    ['an action without an answer', addNote, NO_ANSWER, false],
  ] as const)('after %s: %s', async (_what, click, answer, runStarted) => {
    const { commanded, run, dispatch } = setup();
    answers = [answer];

    await run(() => {
      dispatch(click());
    }, 1);

    expect(commanded.mock.calls).toEqual([[runStarted]]);
  });
});

describe('an unexpected failure', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('of a new key sends nothing, keeps the earlier request, and leaves the next try free', async () => {
    const { result, store, run, dispatch } = setup();
    answers = [NO_ANSWER, failed, failed];
    await run(() => {
      dispatch(addNote());
    }, 1);
    act(() => {
      store.replace(view(2, 'Another text.'));
    });
    const changed = addNote();
    const broken = vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementationOnce(() => {
      throw new Error('No key');
    });

    await unhandledDuring(() => {
      act(() => {
        try {
          dispatch(changed);
        } catch {
          // This test is about what follows, not about how the error comes out.
        }
      });
    });

    expect(broken).toHaveBeenCalledTimes(1);
    expect(keys()).toHaveLength(1);
    expect(result.current.retryable).toBe(true);
    await run(() => {
      result.current.retry();
    }, 2);
    await run(() => {
      dispatch(changed);
    }, 3);
    const sent = keys();
    expect(sent).toHaveLength(3);
    expect(sent[1]).toBe(sent[0]);
    expect(sent[2]).not.toBe(sent[0]);
  });

  it('of a new key leaves the typed reason of an earlier reject to be copied', async () => {
    const { result, dispatch, rejectInPanel } = setup();
    answers = [() => refused(409, 'conflict')];
    readAnswer = () => refused(500, 'internal_error');
    await rejectInPanel('Wrong order', 1);
    expect(result.current.rejecting.rejection).toBeNull();
    expect(result.current.unsentReason).toBe('Wrong order');
    const click = addNote();
    const broken = vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementationOnce(() => {
      throw BROKEN;
    });

    const errors = await unhandledDuring(() => {
      act(() => {
        dispatch(click);
      });
    });

    expect(broken).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([BROKEN]);
    expect(posted('/actions')).toEqual([]);
    expect(result.current.unsentReason).toBe('Wrong order');
  });

  it.each([
    ['an action', addNote, failed, keys],
    ['an agent card', askAgent, started, eventIds],
  ] as const)(
    'of the answer to %s, which breaks the contract, keeps the request and its key',
    async (_what, click, answer, ids) => {
      const { result, run, dispatch } = setup();
      answers = [() => [200, { broken: true }], answer];
      await run(() => {
        dispatch(click());
      }, 1);
      expect(result.current.retryable).toBe(true);

      await run(() => {
        result.current.retry();
      }, 2);

      expect(ids()).toHaveLength(2);
      expect(new Set(ids()).size).toBe(1);
    },
  );
});

describe('after an unexpected error', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is free, keeps the key and does not hide the error', async () => {
    const { result, commanded, run, dispatch } = setup();
    answers = [NO_ANSWER, failed];
    commanded.mockImplementationOnce(() => {
      throw BROKEN;
    });

    const errors = await unhandledDuring(async () => {
      act(() => {
        dispatch(addNote());
      });
      await waitFor(() => {
        expect(result.current.retryable).toBe(true);
      });
    });

    expect(errors).toEqual([BROKEN]);
    expect(result.current.sending).toBe(false);
    expect(result.current.notice).toEqual({
      id: 1,
      outcome: { kind: 'unexpected' },
      summary: null,
    });
    await run(() => {
      result.current.retry();
    }, 2);
    expect(keys()).toHaveLength(2);
    expect(new Set(keys()).size).toBe(1);
  });

  it('closes the dialog of an approval, says so, and keeps the key', async () => {
    const { result, commanded, run, dispatch } = setup();
    answers = [NO_ANSWER, failed];
    commanded.mockImplementationOnce(() => {
      throw BROKEN;
    });
    act(() => {
      dispatch(interaction({ elementId: 'refund', event: 'approve' }));
    });

    const errors = await unhandledDuring(async () => {
      act(() => {
        result.current.approving.confirmApprove();
      });
      expect(result.current.approving).toMatchObject({ sending: true });
      expect(result.current.approving.approval).not.toBeNull();
      await waitFor(() => {
        expect(result.current.approving.approval).toBeNull();
      });
    });

    expect(errors).toEqual([BROKEN]);
    expect(result.current.approving).toMatchObject({ sending: false, inProgress: null });
    expect(result.current.notice?.outcome.kind).toBe('unexpected');
    await run(() => {
      result.current.retry();
    }, 2);
    expect(keys()).toHaveLength(2);
    expect(new Set(keys()).size).toBe(1);
  });

  it('keeps the dialog of a decline, its reason and its id', async () => {
    const { result, store, settled, dispatch } = setup();
    const declined = (): Answer => [200, { action: record('rejected') }];
    answers = [
      () => {
        vi.spyOn(store, 'get').mockImplementationOnce(() => {
          throw BROKEN;
        });
        return declined();
      },
      declined,
    ];
    const confirm = () => {
      act(() => {
        result.current.rejecting.confirmReject('Wrong order');
      });
    };
    act(() => {
      dispatch(interaction({ elementId: 'refund', event: 'reject', route: 'agent' }));
    });

    const errors = await unhandledDuring(async () => {
      confirm();
      await waitFor(() => {
        expect(posted('/actions/decline')).toHaveLength(1);
        expect(result.current.rejecting.sending).toBe(false);
      });
    });

    expect(errors).toEqual([BROKEN]);
    expect(result.current.rejecting.rejection).not.toBeNull();
    confirm();
    await settled(1);
    const ids = posted('/actions/decline').map(({ body }) => Interaction.parse(body).clientEventId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it('that follows a stored decline, the dialog can send the same rejection again', async () => {
    const { result, commanded, settled, dispatch } = setup();
    const declined = (): Answer => [200, { action: record('rejected') }];
    answers = [declined, declined];
    commanded.mockImplementationOnce(() => {
      throw BROKEN;
    });
    const confirm = () => {
      act(() => {
        result.current.rejecting.confirmReject('Wrong order');
      });
    };
    act(() => {
      dispatch(interaction({ elementId: 'refund', event: 'reject', route: 'agent' }));
    });

    const errors = await unhandledDuring(async () => {
      confirm();
      await waitFor(() => {
        expect(result.current.rejecting.problem).toBe(
          'Something went wrong, so the result is not known. Check the case before you try again.',
        );
      });
    });

    expect(errors).toEqual([BROKEN]);
    expect(result.current.rejecting.sending).toBe(false);
    confirm();
    await settled(1);
    expect(result.current.rejecting.rejection).toBeNull();
    const ids = posted('/actions/decline').map(({ body }) => Interaction.parse(body).clientEventId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });
});

describe('the identity of the commands', () => {
  it('stays through a new render, and dispatch stays through an answer', async () => {
    const { result, rerender, run, dispatch } = setup();
    answers = [failed];
    const { commands, retry } = result.current;

    rerender();
    expect(result.current.commands).toBe(commands);
    await run(() => {
      dispatch(addNote());
    }, 1);

    expect(result.current.commands.dispatch).toBe(commands.dispatch);
    expect(result.current.retry).toBe(retry);
  });
});
