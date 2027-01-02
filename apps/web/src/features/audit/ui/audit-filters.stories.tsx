import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fireEvent } from 'storybook/test';

import { AUDIT_TYPES } from '../utils/audit-words';
import { AuditFilters } from './audit-filters';

const [firstType] = AUDIT_TYPES;

const meta = {
  component: AuditFilters,
  args: { initial: {}, onApply: () => undefined, onClear: () => undefined },
} satisfies Meta<typeof AuditFilters>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Filled: Story = {
  args: {
    initial: {
      ...(firstType !== undefined && { type: firstType }),
      from: '2026-11-01T08:00:00.000Z',
      to: '2026-11-30T17:30:00.000Z',
    },
  },
};

/** A year that some browsers let through although the field has a limit. */
export const WithError: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const form = canvasElement.querySelector('form');
    if (form === null) throw new Error('There is no form');
    form.noValidate = true;
    await fireEvent.change(canvas.getByLabelText('From (UTC)'), {
      target: { value: '12026-01-01T00:00' },
    });
    await userEvent.click(canvas.getByRole('button', { name: 'Apply filters' }));
    await canvas.findByText('Enter a date up to the year 9999.');
  },
};
