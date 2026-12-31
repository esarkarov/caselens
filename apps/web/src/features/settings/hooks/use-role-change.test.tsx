import type { Member } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/shared/api-client';

import { memberKeys } from '../api/members';
import { useRoleChange } from './use-role-change';

const member: Member = {
  id: globalThis.crypto.randomUUID(),
  userId: globalThis.crypto.randomUUID(),
  name: 'Avery Tier1',
  email: 'avery@example.com',
  role: 'tier2',
};

describe('useRoleChange after an unexpected error', () => {
  afterEach(() => {
    Reflect.deleteProperty(ApiError, Symbol.hasInstance);
    vi.unstubAllGlobals();
  });

  it('says that the change is not known, reads the list again, and is free for the next one', async () => {
    const broken = new Error('Broken');
    Object.defineProperty(ApiError, Symbol.hasInstance, {
      configurable: true,
      value: () => {
        throw broken;
      },
    });
    const answers = [new Response(null, { status: 418 }), Response.json({ member })];
    const send = vi.fn(() => Promise.resolve(answers.shift() ?? Response.error()));
    vi.stubGlobal('fetch', send);
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('caselens-csrf=x');
    const client = new QueryClient();
    const reread = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useRoleChange(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    await act(async () => {
      await expect(result.current.change(member.id, 'tier2')).rejects.toBe(broken);
    });

    expect(result.current.notice).toEqual({ id: 2, outcome: { kind: 'failed' } });
    expect(result.current.sending).toBe(false);
    expect(reread).toHaveBeenCalledExactlyOnceWith({ queryKey: memberKeys.list() });

    await act(() => result.current.change(member.id, 'tier2'));

    expect(send).toHaveBeenCalledTimes(2);
    expect(result.current.notice?.outcome).toEqual({ kind: 'changed', member });
  });
});
