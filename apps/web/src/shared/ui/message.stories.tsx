import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Button } from './button';
import { Message, type MessageProps } from './message';

const meta = {
  component: Message,
  args: {
    tone: 'success',
    title: 'Approved.',
    detail: 'The server ran the action. Refund 57.00 USD on order EX-1001',
  },
} satisfies Meta<typeof Message>;

export default meta;
type Story = StoryObj<typeof meta>;

const INFORMATION: MessageProps = {
  tone: 'progress',
  title: 'Already decided:',
  detail: 'Casey Manager approved this request. Your decision changed nothing.',
};
const WARNING: MessageProps = {
  tone: 'warning',
  title: 'Result not known.',
  detail:
    'The server had an error, so the result is not known. Check the case before you try again.',
};
const PROBLEM: MessageProps = {
  tone: 'problem',
  title: 'Not done:',
  detail: 'the case is closed.',
};
const KINDS: readonly MessageProps[] = [meta.args, INFORMATION, WARNING, PROBLEM];

export const Success: Story = {};

export const Information: Story = { args: INFORMATION };

export const Warning: Story = { args: WARNING };

export const Problem: Story = { args: PROBLEM };

/** Icon and frame tell them apart, also without colour. */
export const TheKindsBesideEachOther: Story = {
  render: () => (
    <div className="grid gap-4 md:grid-cols-2">
      {KINDS.map((kind) => (
        <Message key={kind.tone} {...kind} />
      ))}
    </div>
  ),
};

export const Sending: Story = {
  args: {
    tone: 'sending',
    title: 'Sending your decision… Refund 57.00 USD on order EX-1001',
    detail: undefined,
    roomFor: meta.args.detail,
  },
};

export const OneSentence: Story = {
  args: {
    tone: 'problem',
    title: 'The members could not be loaded.',
    detail: undefined,
    action: (
      <Button variant="outline" size="small">
        Try again
      </Button>
    ),
  },
};
