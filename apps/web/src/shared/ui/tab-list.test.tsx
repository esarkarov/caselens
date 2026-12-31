import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TabList } from './tab-list';

describe('TabList', () => {
  it('leaves room for the focus ring, because the list cuts off what stands out', () => {
    render(
      <TabList
        label="Requests by status"
        tabs={[
          { key: 'pending', label: 'Waiting' },
          { key: 'approved', label: 'Approved' },
        ]}
        selected="pending"
        tabId={(key) => key}
        panelId={() => 'panel'}
        onSelect={() => undefined}
      />,
    );

    expect(screen.getByRole('tablist')).toHaveClass('overflow-x-auto', 'p-1.5', '-m-1.5');
    expect(screen.getByRole('tablist'), 'closer only below 390 px').toHaveClass(
      'gap-x-5.5',
      'max-[389px]:gap-x-2',
    );
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveClass('focus-visible:outline-3', 'focus-visible:outline-offset-2');
    }
  });

  describe('in a list that is too narrow', () => {
    const LIST_WIDTH = 100;
    const TAB_WIDTH = 60;
    const KEYS = ['one', 'two', 'three'] as const;
    type Key = (typeof KEYS)[number];

    const list = (selected: Key) => (
      <TabList
        label="Numbers"
        tabs={KEYS.map((key) => ({ key, label: key }))}
        selected={selected}
        tabId={(key) => key}
        panelId={() => 'panel'}
        onSelect={() => undefined}
      />
    );

    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        const at = KEYS.findIndex((key) => key === this.id);
        if (at === -1) return new DOMRect(0, 0, LIST_WIDTH, 44);
        const scrolled = this.parentElement?.scrollLeft ?? 0;
        return new DOMRect(at * TAB_WIDTH - scrolled, 0, TAB_WIDTH, 44);
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('shows the chosen tab whole, with room for its focus ring, and moves back too', () => {
      const { rerender } = render(list('three'));
      const tabs = screen.getByRole('tablist');
      expect(tabs.scrollLeft).toBe(3 * TAB_WIDTH + 6 - LIST_WIDTH);

      rerender(list('two'));
      expect(tabs.scrollLeft).toBe(TAB_WIDTH - 6);
    });

    it('does not move for a tab that is whole already', () => {
      render(list('one'));

      expect(screen.getByRole('tablist').scrollLeft).toBeLessThanOrEqual(0);
    });
  });
});
