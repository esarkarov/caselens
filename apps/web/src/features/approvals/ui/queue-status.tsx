'use client';

import { Inbox } from 'lucide-react';

import { EmptyState } from '@/shared/ui/empty-state';

import type { QueueRow, QueueTab } from '../models/queue';
import { describeRequestCount } from '../utils/queue';

interface QueueStatusProps {
  tab: QueueTab;
  rows: readonly QueueRow[];
  isComplete: boolean;
}

export function QueueStatus({ tab, rows, isComplete }: Readonly<QueueStatusProps>) {
  return (
    <div role="status" aria-label="Queue" className="text-body text-ink2">
      {rows.length === 0 ? (
        <EmptyState icon={Inbox} detail={tab.emptyDetail}>
          {tab.emptyTitle}
        </EmptyState>
      ) : (
        <p>{describeRequestCount(tab.status, rows, isComplete)}</p>
      )}
    </div>
  );
}
