import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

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
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveClass('focus-visible:outline-3', 'focus-visible:outline-offset-2');
    }
  });
});
