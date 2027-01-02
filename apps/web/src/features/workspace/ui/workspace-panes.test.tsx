import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIRST_PANES, WorkspacePanes } from './workspace-panes';

let resize: (width: number) => void = () => undefined;

class FakeResizeObserver {
  constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
    resize = (width) => {
      act(() => {
        callback([{ contentRect: { width } }]);
      });
    };
  }
  observe(): void {}
  disconnect(): void {}
}

function Panes() {
  const [choice, setChoice] = useState(FIRST_PANES);
  return (
    <WorkspacePanes
      choice={choice}
      onChoose={setChoice}
      caseView={<input aria-label="Draft" />}
      record={<p>Limits</p>}
      activity={<input aria-label="Question" />}
    />
  );
}

const tabs = () => screen.queryAllByRole('tab').map((tab) => tab.textContent);
const chosen = () => screen.getByRole('tab', { selected: true });

describe('WorkspacePanes', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('has the regions in reading order, and no tab roles before it is measured', () => {
    render(<Panes />);

    expect(screen.getAllByRole('region').map((region) => region.getAttribute('id'))).toEqual(
      ['Case view', 'Record', 'Activity'].map((name) =>
        screen.getByRole('region', { name }).getAttribute('id'),
      ),
    );
    expect(tabs()).toEqual([]);
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it.each([
    [390, ['Case', 'Record', 'Activity'], 'Case'],
    [779, ['Case', 'Record', 'Activity'], 'Case'],
    [780, ['Record', 'Activity'], 'Record'],
    [1199, ['Record', 'Activity'], 'Record'],
  ])('at %d px of its own width the tabs are %j', (width, names, first) => {
    render(<Panes />);
    resize(width);

    expect(tabs()).toEqual(names);
    expect(chosen()).toHaveTextContent(first);
    expect(screen.getAllByRole('tabpanel')).toHaveLength(names.length);
  });

  it('drops the tab roles again when all panes fit', () => {
    render(<Panes />);
    resize(390);
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    resize(1200);

    expect(screen.queryByRole('tablist')).toBeNull();
    expect(tabs()).toEqual([]);
    expect(screen.queryAllByRole('tabpanel')).toEqual([]);
    expect(screen.getAllByRole('region')).toHaveLength(3);
  });

  it('is used with the arrow keys, Home and End, with one tab stop', async () => {
    const user = userEvent.setup();
    render(<Panes />);
    resize(390);

    await user.tab();
    expect(chosen()).toHaveFocus();
    const steps = [
      ['{ArrowRight}', 'Record'],
      ['{ArrowRight}', 'Activity'],
      ['{ArrowRight}', 'Case'],
      ['{ArrowLeft}', 'Activity'],
      ['{Home}', 'Case'],
      ['{End}', 'Activity'],
    ] as const;
    for (const [key, name] of steps) {
      await user.keyboard(key);
      expect(chosen()).toHaveTextContent(name);
      expect(chosen()).toHaveFocus();
    }
    expect(screen.getAllByRole('tab').filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
    const panel = document.getElementById(chosen().getAttribute('aria-controls') ?? '');
    expect(panel).toBe(screen.getByRole('tabpanel', { name: 'Activity' }));
  });

  it('draws the focus ring inside the tabs and the side panes, where nothing cuts it off', () => {
    render(<Panes />);
    resize(390);

    const inside = [
      ...screen.getAllByRole('tab'),
      ...['Record', 'Activity'].map((name) => screen.getByRole('tabpanel', { name, hidden: true })),
    ];
    expect(inside).toHaveLength(5);
    for (const element of inside) {
      expect(element).toHaveClass('focus-visible:outline-3', 'focus-visible:-outline-offset-3');
      expect(element).not.toHaveClass('focus-visible:outline-offset-2');
    }
  });

  it('keeps every pane mounted, once, with what was typed, through every tab and width', async () => {
    const user = userEvent.setup();
    render(<Panes />);
    const draft = screen.getByLabelText('Draft');
    const question = screen.getByLabelText('Question');
    await user.type(draft, 'Dear Riley');
    await user.type(question, 'Why?');

    for (const width of [390, 800, 1300, 390]) {
      resize(width);
      for (const name of ['Record', 'Activity']) {
        await user.click(screen.getByRole(width === 1300 ? 'button' : 'tab', { name }));
        expect(screen.queryAllByLabelText('Draft')).toEqual([draft]);
        expect(screen.queryAllByLabelText('Question')).toEqual([question]);
        expect(draft).toHaveValue('Dear Riley');
        expect(question).toHaveValue('Why?');
      }
    }
  });
});
