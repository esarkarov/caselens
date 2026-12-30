import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';

import { TabList } from './tab-list';

type Key = 'case' | 'record' | 'activity';

const TABS: readonly { readonly key: Key; readonly label: string }[] = [
  { key: 'case', label: 'Case view' },
  { key: 'record', label: 'Record' },
  { key: 'activity', label: 'Activity' },
];

function TabsWithPanels() {
  const [selected, setSelected] = useState<Key>('case');
  return (
    <>
      <TabList
        label="Parts of the case"
        tabs={TABS}
        selected={selected}
        tabId={(key) => `tab-${key}`}
        panelId={(key) => `panel-${key}`}
        onSelect={setSelected}
      />
      {TABS.map(({ key, label }) => (
        <div
          key={key}
          role="tabpanel"
          id={`panel-${key}`}
          aria-labelledby={`tab-${key}`}
          hidden={key !== selected}
          className="py-4 text-body"
        >
          {label}
        </div>
      ))}
    </>
  );
}

const meta = { render: () => <TabsWithPanels /> } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ThreeTabs: Story = {};
