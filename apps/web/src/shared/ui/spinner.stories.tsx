import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Button } from './button';
import { Spinner } from './spinner';

const meta = { component: Spinner } satisfies Meta<typeof Spinner>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Each size where it is used, always beside a word. The theme of the toolbar shows both looks. */
export const EverySize: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-5 text-ink">
      <p className="flex items-center gap-1.5 text-label text-muted">
        <Spinner size="small" />
        Updating…
      </p>
      <Button pending pendingWords="Approving…">
        Approve refund
      </Button>
      <Button variant="outline" pending pendingWords="Rejecting…">
        Reject…
      </Button>
      <p className="flex items-center gap-2.5 text-body text-ink2">
        <Spinner size="large" />
        Sending your decision…
      </p>
    </div>
  ),
};
