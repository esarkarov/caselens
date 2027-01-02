import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CaseExcerpt } from './case-excerpt';

const meta = { component: CaseExcerpt } satisfies Meta<typeof CaseExcerpt>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Example: Story = {};
