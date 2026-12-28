'use client';

import type { RendererHost } from '@caselens/renderer';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { findPolicyClause } from '@/entities/policy';

import { loadDatasetPage } from './session-queries';

const NO_LINK_HOSTS: ReadonlySet<string> = new Set();

export type HostCommands = Pick<RendererHost, 'dispatch' | 'describeAction'>;

export function useRendererHost(sessionId: string, commands: HostCommands): RendererHost {
  const client = useQueryClient();
  // Apart from the commands: a component loads again when its loader is a new function, and the
  // commands are new after every cancelled approval.
  const loaders = useMemo<Pick<RendererHost, 'loadDatasetPage' | 'resolvePolicyClause'>>(
    () => ({
      loadDatasetPage: (datasetId, cursor, limit) =>
        loadDatasetPage(client, sessionId, datasetId, cursor, limit),
      resolvePolicyClause: (clauseId) => findPolicyClause(client, clauseId),
    }),
    [client, sessionId],
  );
  return useMemo<RendererHost>(
    () => ({
      ...loaders,
      dispatch: commands.dispatch,
      describeAction: commands.describeAction,
      allowedLinkHosts: NO_LINK_HOSTS,
      onUnsupported: () => undefined,
    }),
    [loaders, commands],
  );
}
