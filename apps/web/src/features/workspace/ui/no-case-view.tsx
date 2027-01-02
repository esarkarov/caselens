import { Inbox } from 'lucide-react';

import { EmptyState } from '@/shared/ui/empty-state';

/** What stands in the middle pane of a case that has no view and no run that makes one. */
export const NoCaseView = () => (
  <EmptyState icon={Inbox} detail="Ask the agent a question to start.">
    No case view yet.
  </EmptyState>
);
