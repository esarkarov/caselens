import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { ApiError } from '@/shared/api-client';

import { RequestProblem } from './request-problem';

const meta = {
  component: RequestProblem,
  args: { error: new ApiError(500, null) },
} satisfies Meta<typeof RequestProblem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unknown: Story = {};

export const SignedOut: Story = { args: { error: new ApiError(401, null) } };

export const NoAccess: Story = { args: { error: new ApiError(403, null) } };

export const TooManyRequests: Story = { args: { error: new ApiError(429, null, 30) } };

export const NotFound: Story = { args: { error: new ApiError(404, null) } };

/** One part of a page asks again without a reload. */
export const PartOfAPage: Story = {
  args: { retry: { missing: 'The members could not be loaded.', onRetry: () => undefined } },
};

const REFRESH = {
  missing: 'The members could not be refreshed, so this list may be out of date.',
  onRetry: () => undefined,
  kept: true,
};

/** The last answer is still on the page. */
export const OutOfDate: Story = { args: { retry: REFRESH } };

export const TryingAgain: Story = { args: { retry: { ...REFRESH, retrying: true } } };
