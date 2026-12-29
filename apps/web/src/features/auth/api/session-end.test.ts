import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import type { SessionEndReason } from '../models/session-end-reason';
import { createSessionEnd } from './session-end';

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const steps: string[] = [];
  const cancel = vi.spyOn(client, 'cancelQueries');
  const clear = vi.spyOn(client, 'clear');
  cancel.mockImplementation(async (...args) => {
    steps.push('cancel queries');
    await QueryClient.prototype.cancelQueries.apply(client, args);
  });
  clear.mockImplementation(() => {
    steps.push('clear caches');
    QueryClient.prototype.clear.call(client);
  });
  const left: SessionEndReason[] = [];
  const session = createSessionEnd({
    client,
    closeStreams: () => steps.push('close streams'),
    hide: (reason) => steps.push(`hide: ${reason}`),
    leave: (reason) => {
      steps.push('leave');
      left.push(reason);
    },
  });
  return { client, steps, left, session };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('createSessionEnd', () => {
  it('closes the stream, stops and drops every request and result, hides the page, then leaves', () => {
    const { client, steps, left, session } = setup();
    client.setQueryData(['cases', 'list'], { items: ['HG-1001: a customer'] });
    client.getMutationCache().build(client, { mutationFn: () => Promise.resolve() });

    session.end('signed_out');

    expect(steps).toEqual([
      'close streams',
      'cancel queries',
      'clear caches',
      'hide: signed_out',
      'leave',
    ]);
    expect(left).toEqual(['signed_out']);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(session.hasEnded()).toBe(true);
  });

  it('does it once, however often and for whatever reason it is asked', () => {
    const { steps, left, session } = setup();

    session.end('ended');
    session.end('ended');
    session.end('signed_out');

    expect(steps.filter((step) => step === 'leave')).toHaveLength(1);
    expect(left).toEqual(['ended']);
  });

  it('keeps an answer that arrives late out of the cache', async () => {
    const { client, session } = setup();
    let answer: (value: string[]) => void = () => undefined;
    const late = client
      .query({
        queryKey: ['cases', 'list'],
        queryFn: () =>
          new Promise<string[]>((resolve) => {
            answer = resolve;
          }),
      })
      .catch(() => 'cancelled');

    session.end('ended');
    answer(['HG-1001: a customer']);
    await late;
    client.setQueryData(['cases', 'detail'], { subject: 'typed after the end' });
    client.getMutationCache().build(client, { mutationFn: () => Promise.resolve() });
    await tick();

    expect(client.getQueryData(['cases', 'list'])).toBeUndefined();
    expect(client.getQueryData(['cases', 'detail'])).toBeUndefined();
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(client.getMutationCache().getAll()).toEqual([]);
  });
});
