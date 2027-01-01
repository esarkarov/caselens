import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApproveDialog } from './approve-dialog';

const MORE = 'Scroll to read the whole text.';
const ROOM = 360;

/** jsdom has no layout: the heights are given, and the observer is called by hand. */
let textHeight = 0;
let sizeChanged: (() => void)[] = [];

class FakeResizeObserver {
  constructor(private readonly changed: () => void) {}
  observe(): void {
    sizeChanged.push(this.changed);
    this.changed();
  }
  unobserve(): void {
    this.disconnect();
  }
  disconnect(): void {
    sizeChanged = sizeChanged.filter((changed) => changed !== this.changed);
  }
}

const text = 'We checked your order.';

const show = () =>
  render(
    <ApproveDialog
      approval={{
        kind: 'reply',
        elementId: 'reply',
        surfaceRev: 1,
        offer: { actionId: 'sendReply', args: { body: text } },
        summary: 'Send this reply to the customer by email',
        text,
      }}
      warnings={[]}
      sending={false}
      onConfirm={() => undefined}
      onCancel={() => undefined}
      onShow={() => undefined}
    />,
  );

const box = () => screen.getByRole('region', { name: 'Text of the reply' });

beforeEach(() => {
  sizeChanged = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => textHeight);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() =>
    Math.min(textHeight, ROOM),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the text of a reply in its dialog', () => {
  it('says that it goes on when it is longer than its box', () => {
    textHeight = ROOM + 200;
    show();

    expect(screen.getByText(MORE)).toBeVisible();
    expect(box()).toHaveAccessibleDescription(MORE);
  });

  it('says nothing when the whole text fits', () => {
    textHeight = ROOM;
    show();

    expect(screen.queryByText(MORE)).not.toBeInTheDocument();
    expect(box()).not.toHaveAccessibleDescription();
  });

  it('follows a change of the room, as when a phone is turned', () => {
    textHeight = ROOM;
    show();
    textHeight = ROOM + 200;
    act(() => {
      for (const changed of sizeChanged) changed();
    });
    expect(screen.getByText(MORE)).toBeInTheDocument();

    textHeight = ROOM - 100;
    act(() => {
      for (const changed of sizeChanged) changed();
    });
    expect(screen.queryByText(MORE)).not.toBeInTheDocument();
  });

  it('is reached with the keyboard from the button that has the focus', async () => {
    textHeight = ROOM + 200;
    const user = userEvent.setup();
    show();

    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(box()).toHaveFocus();
  });
});
