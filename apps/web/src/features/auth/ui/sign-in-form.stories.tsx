import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { SignInForm } from './sign-in-form';

const meta = {
  component: SignInForm,
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <div style={{ maxWidth: '24rem' }}>
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof SignInForm>;

export default meta;
type Story = StoryObj<typeof meta>;

const fill: NonNullable<Story['play']> = async ({ canvas, userEvent }) => {
  await userEvent.type(canvas.getByLabelText('Email'), 'agent@shop.example');
  await userEvent.type(canvas.getByLabelText('Password'), globalThis.crypto.randomUUID());
};

export const Empty: Story = {};

export const Filled: Story = { play: fill };

/** The refusal is answered here: a story never asks the API. */
export const WithError: Story = {
  beforeEach: () => {
    const { fetch } = globalThis;
    globalThis.fetch = () =>
      Promise.resolve(Response.json({ code: 'INVALID_EMAIL_OR_PASSWORD' }, { status: 401 }));
    return () => {
      globalThis.fetch = fetch;
    };
  },
  play: async (context) => {
    await fill(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: 'Sign in' }));
    await context.canvas.findByText('Email or password is not correct.');
  },
};
