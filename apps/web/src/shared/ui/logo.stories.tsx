import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Logo } from './logo';

const meta = {
  component: Logo,
  args: { margin: 'fill-accent' },
} satisfies Meta<typeof Logo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No marker colour: the logo is not a call to look. */
export const OnTheSheet: Story = {};
