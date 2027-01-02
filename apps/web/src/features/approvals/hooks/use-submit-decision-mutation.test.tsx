import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DecisionOutcome } from '../models/decision';
import { approvalsRepository } from '../repositories/approvals-repository';
import { createApprovalRequest } from '../testing/approval-request';
import { approvalKeys } from './use-approvals-query';
import { useSubmitDecisionMutation } from './use-submit-decision-mutation';

const submission = {
  approvalRequest: createApprovalRequest(),
  decision: { decision: 'reject', reason: 'No photo' },
} as const;

function renderMutation(client: QueryClient) {
  const onSuccess = vi.fn<(outcome: DecisionOutcome) => void>();
  const onError = vi.fn<(error: Error) => void>();
  const { result } = renderHook(() => useSubmitDecisionMutation({ onSuccess, onError }), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { result, onSuccess, onError };
}

describe('useSubmitDecisionMutation', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  it('never sends a decision again after an error, whatever the client does by default', async () => {
    const broken = new Error('Broken');
    const submit = vi.spyOn(approvalsRepository, 'submitDecision').mockRejectedValue(broken);
    const client = new QueryClient({
      defaultOptions: { mutations: { retry: 2, retryDelay: 0 } },
    });
    const { result, onError } = renderMutation(client);

    await act(async () => {
      await expect(result.current.mutateAsync(submission)).rejects.toBe(broken);
    });

    expect(submit).toHaveBeenCalledExactlyOnceWith(submission.approvalRequest, submission.decision);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('sends a decision at once while the browser says that it is offline', async () => {
    const submit = vi
      .spyOn(approvalsRepository, 'submitDecision')
      .mockResolvedValue({ kind: 'unreached' });
    onlineManager.setOnline(false);
    const { result, onSuccess } = renderMutation(new QueryClient());

    act(() => {
      result.current.mutate(submission);
    });

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledOnce();
    });
    expect(submit).toHaveBeenCalledOnce();
    expect(result.current.isPaused).toBe(false);
  });

  it('hands over the outcome before it reads the queue again', async () => {
    vi.spyOn(approvalsRepository, 'submitDecision').mockResolvedValue({ kind: 'rejected' });
    const client = new QueryClient();
    const readAgain = vi.spyOn(client, 'invalidateQueries');
    const { result, onSuccess } = renderMutation(client);

    await act(() => result.current.mutateAsync(submission));

    expect(readAgain).toHaveBeenCalledExactlyOnceWith({ queryKey: approvalKeys.all() });
    expect(onSuccess.mock.calls[0]?.[0]).toEqual({ kind: 'rejected' });
    expect(onSuccess).toHaveBeenCalledBefore(readAgain);
  });

  it('leaves no typed reason in the cache once it is reset', async () => {
    vi.spyOn(approvalsRepository, 'submitDecision').mockResolvedValue({ kind: 'rejected' });
    const client = new QueryClient();
    const { result } = renderMutation(client);
    await act(() => result.current.mutateAsync(submission));
    expect(client.getMutationCache().getAll()).toHaveLength(1);

    act(() => {
      result.current.reset();
    });

    await waitFor(() => {
      expect(client.getMutationCache().getAll()).toEqual([]);
    });
  });
});
