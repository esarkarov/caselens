import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  Skeleton,
  SkeletonButton,
  SkeletonField,
  SkeletonHeading,
  SkeletonIcon,
  SkeletonLine,
  SkeletonPanel,
  SkeletonTable,
} from './skeleton';

const PULSE = 'motion-safe:animate-skeleton';

describe('Skeleton', () => {
  it('is not heard by a screen reader, and waits a moment before it is seen', () => {
    render(
      <Skeleton>
        <SkeletonLine className="w-20" />
      </Skeleton>,
    );

    const [skeleton] = document.querySelectorAll('[aria-hidden="true"]');
    expect(skeleton).toHaveClass('seen-after-a-moment');
    expect(skeleton).toHaveTextContent(/^$/);
  });

  it.each([
    ['a line', <SkeletonLine key="part" />],
    ['a heading', <SkeletonHeading key="part" />],
    ['an icon', <SkeletonIcon key="part" />],
    ['a button', <SkeletonButton key="part" />],
    ['a field', <SkeletonField key="part" />],
  ])('moves %s only for a person who has not asked for less motion', (_, part) => {
    const { container } = render(part);

    const moving = [...container.querySelectorAll('*')].filter((element) =>
      /animate/.test(element.className),
    );
    expect(moving).toHaveLength(1);
    expect(moving[0]).toHaveClass(PULSE);
  });

  it('gives a line the height of the text it stands for', () => {
    const { container } = render(<SkeletonLine className="w-20 text-queue-subject" />);

    expect(container.firstElementChild).toHaveClass('h-[1lh]', 'text-queue-subject', 'w-20');
  });

  it('keeps the frame of a panel still and moves only what it holds', () => {
    const { container } = render(
      <SkeletonPanel>
        <SkeletonLine />
      </SkeletonPanel>,
    );

    expect(container.firstElementChild?.className).not.toMatch(/animate/);
    expect(container.querySelectorAll(`[class~="${PULSE}"]`)).toHaveLength(1);
  });

  it('draws a table with its real column names and one line in each cell', () => {
    render(
      <SkeletonTable
        rows={2}
        columns={[
          { name: 'Case', lines: ['w-16'] },
          { name: 'Subject', cell: 'w-full', lines: ['w-3/5', 'w-4/5'] },
        ]}
      />,
    );

    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Case',
      'Subject',
    ]);
    const cells = screen.getAllByRole('cell');
    expect(cells).toHaveLength(4);
    expect(cells.map((cell) => cell.firstElementChild?.className)).toEqual([
      expect.stringContaining('w-16'),
      expect.stringContaining('w-3/5'),
      expect.stringContaining('w-16'),
      expect.stringContaining('w-4/5'),
    ]);
  });
});
