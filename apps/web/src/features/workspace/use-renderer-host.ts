'use client';

import type { RendererHost } from '@caselens/renderer';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { findPolicyClause, loadDatasetPage } from './queries';

const NO_LINK_HOSTS: ReadonlySet<string> = new Set();

export function useRendererHost(sessionId: string) {
  const client = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const host = useMemo<RendererHost>(
    () => ({
      // Paging goes through loadDatasetPage. Agent and action events arrive with Phase 6.
      dispatch: (interaction) => {
        if (interaction.route !== 'data') setNotice('This action is not available yet.');
      },
      loadDatasetPage: (datasetId, cursor, limit) =>
        loadDatasetPage(client, sessionId, datasetId, cursor, limit),
      resolvePolicyClause: (clauseId) => findPolicyClause(client, clauseId),
      describeAction: () => Promise.resolve(null),
      allowedLinkHosts: NO_LINK_HOSTS,
      onUnsupported: () => undefined,
    }),
    [client, sessionId],
  );
  return { host, notice };
}
