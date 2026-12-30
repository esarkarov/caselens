import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { ScrollRegion } from './scroll-region';

const COLUMNS = ['Order', 'Customer', 'Promised', 'Delivered', 'Weekdays late', 'Requested by'];

const meta = {
  component: ScrollRegion,
  args: {
    label: 'Late orders',
    children: (
      <table className="text-body" style={{ minWidth: '60rem' }}>
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col" className="text-left text-label text-muted">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {COLUMNS.map((column) => (
              <td key={column}>Invented value</td>
            ))}
          </tr>
        </tbody>
      </table>
    ),
  },
} satisfies Meta<typeof ScrollRegion>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The table scrolls inside its region, and the page keeps its width. */
export const WideTable: Story = {};
