'use client';

import type { RendererHost } from '@caselens/renderer';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { findPolicyClause } from '@/features/policies';

import { loadDatasetPage } from './queries';

const NO_LINK_HOSTS: ReadonlySet<string> = new Set();

export type HostCommands = Pick<RendererHost, 'dispatch' | 'describeAction'>;

export function useRendererHost(sessionId: string, commands: HostCommands): RendererHost {
  const client = useQueryClient();
  return useMemo<RendererHost>(
    () => ({
      dispatch: commands.dispatch,
      loadDatasetPage: (datasetId, cursor, limit) =>
        loadDatasetPage(client, sessionId, datasetId, cursor, limit),
      resolvePolicyClause: (clauseId) => findPolicyClause(client, clauseId),
      describeAction: commands.describeAction,
      allowedLinkHosts: NO_LINK_HOSTS,
      onUnsupported: () => undefined,
    }),
    [client, sessionId, commands],
  );
}
