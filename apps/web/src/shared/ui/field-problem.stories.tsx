import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { FIELD, FIELD_LABEL } from './field';
import { FieldProblem } from './field-problem';

const meta = {
  component: FieldProblem,
  args: { id: 'reason-problem', children: 'Enter a reason before you reject.' },
} satisfies Meta<typeof FieldProblem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BelowItsField: Story = {
  render: (args) => (
    <div className="flex flex-col gap-2 text-body">
      <label htmlFor="reason" className={FIELD_LABEL}>
        Reason
      </label>
      <textarea id="reason" aria-invalid aria-describedby={args.id} className={FIELD} />
      <FieldProblem {...args} />
    </div>
  ),
};
