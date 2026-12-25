import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { expectNoSeriousA11yViolations, renderSurface, surfaceOf } from '../test-utils';

const text = (value: string) => ({ type: 'Text', props: { text: value } });

describe('layout components', () => {
  it('Stack lays out children with enumerated classes only', async () => {
    const { container } = renderSurface(
      surfaceOf({
        root: {
          type: 'Stack',
          props: { direction: 'row', gap: 'lg', wrap: true },
          children: ['a', 'b'],
        },
        a: text('A'),
        b: text('B'),
      }),
    );
    const stack = container.querySelector('[data-view]')?.firstElementChild;
    expect(stack).toHaveClass('flex', 'flex-row', 'gap-6', 'flex-wrap');
    expect(stack?.children).toHaveLength(2);
    await expectNoSeriousA11yViolations(container);
  });

  it('Grid collapses to one column on narrow screens', async () => {
    const { container } = renderSurface(
      surfaceOf({
        root: { type: 'Grid', props: { columns: 3 }, children: ['a', 'b', 'c'] },
        a: text('A'),
        b: text('B'),
        c: text('C'),
      }),
    );
    expect(container.querySelector('[data-view]')?.firstElementChild).toHaveClass(
      'grid',
      'grid-cols-1',
      'sm:grid-cols-2',
      'lg:grid-cols-3',
    );
    await expectNoSeriousA11yViolations(container);
  });

  it('Card names its section by the title and states its tone in text', async () => {
    const { container } = renderSurface(
      surfaceOf({
        root: {
          type: 'Card',
          props: { title: 'Recommended resolution', description: 'Based on LD-1', tone: 'warning' },
          children: ['a'],
        },
        a: text('Refund the shipping fee.'),
      }),
    );
    expect(screen.getByRole('region', { name: 'Recommended resolution' })).toBeInTheDocument();
    expect(screen.getByText('Warning')).toBeInTheDocument();
    expect(screen.getByText('Based on LD-1')).toBeInTheDocument();
    await expectNoSeriousA11yViolations(container);
  });

  it('Tabs switch panels with the keyboard and never dispatch the local change event', async () => {
    const user = userEvent.setup();
    const { container, host } = renderSurface(
      surfaceOf({
        root: {
          type: 'Tabs',
          props: { label: 'Evidence', tabs: [{ label: 'Summary' }, { label: 'Scans' }] },
          children: ['one', 'two'],
        },
        one: text('Summary panel'),
        two: text('Scans panel'),
      }),
    );
    expect(screen.getByRole('tablist', { name: 'Evidence' })).toBeInTheDocument();
    expect(screen.getByText('Summary panel')).toBeVisible();
    expect(screen.getByText('Scans panel')).not.toBeVisible();
    await user.tab();
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Scans' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Scans panel')).toBeVisible();
    expect(screen.getByText('Summary panel')).not.toBeVisible();
    expect(host.dispatched).toEqual([]);
    await expectNoSeriousA11yViolations(container);
  });
});
