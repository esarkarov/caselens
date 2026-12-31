import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Updating } from './updating';

const meta = { component: Updating } satisfies Meta<typeof Updating>;

export default meta;
type Story = StoryObj<typeof meta>;

/** It appears after two seconds. */
export const SlowReload: Story = {};
