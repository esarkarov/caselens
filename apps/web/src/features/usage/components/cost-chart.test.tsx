import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { usageByDay } from '../utils/usage-cost';
import { addDays } from '../utils/usage-range';
import { CostChart } from './cost-chart';

const FIRST = '2026-12-01';

const daysOf = (costs: Readonly<Record<string, number | null>>) =>
  usageByDay(
    Object.entries(costs).map(([day, costMicros]) => ({
      userId: globalThis.crypto.randomUUID(),
      name: 'Avery Tier1',
      day,
      runs: 1,
      inputTokens: 1,
      outputTokens: 1,
      costMicros,
    })),
  );

const show = (costs: Readonly<Record<string, number | null>>, through: string) =>
  render(<CostChart days={daysOf(costs)} range={{ from: FIRST, through }} />);

const bars = (container: HTMLElement) => container.querySelectorAll('rect');

describe('CostChart', () => {
  it.each([
    ['no day', {}],
    ['one day', { [FIRST]: 50_000 }],
    ['two days without a cost above zero', { [FIRST]: 0, '2026-12-02': null }],
  ])('draws nothing for %s with data', (_case, costs) => {
    const { container } = show(costs, '2026-12-07');

    expect(container).toBeEmptyDOMElement();
  });

  it('draws two days, and leaves the place of a day without a run empty', () => {
    const { container } = show({ [FIRST]: 50_000, '2026-12-03': 100_000 }, '2026-12-03');

    const [first, second] = bars(container);
    expect(bars(container)).toHaveLength(2);
    expect(first).toHaveAttribute('height', '50%');
    expect(second).toHaveAttribute('height', '100%');
    expect(Number.parseFloat(first?.getAttribute('x') ?? '')).toBeLessThan(33.3);
    expect(Number.parseFloat(second?.getAttribute('x') ?? '')).toBeGreaterThan(66.6);
  });

  it('describes itself in words, and says where every number is', () => {
    show({ [FIRST]: 50_000, '2026-12-03': 128_052 }, '2026-12-03');

    expect(
      screen.getByRole('img', {
        name: 'Bar chart of the estimated cost per day in USD, 1 Dec 2026 to 3 Dec 2026. Highest: 0.13 USD on 3 Dec 2026. The table below has every number.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Estimated cost per day' })).toBeInTheDocument();
    expect(
      screen.getByText(/^In US dollars \(USD\)\..*Highest: 0\.13 USD on 3 Dec 2026\./),
    ).toBeVisible();
  });

  it('marks a day whose cost is not known, and a day that cost nothing, without a bar', () => {
    const { container } = show(
      { [FIRST]: 50_000, '2026-12-02': null, '2026-12-03': 0 },
      '2026-12-04',
    );

    expect(bars(container)).toHaveLength(1);
    expect(screen.getByText('?')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText(/“\?” is a day with a run that has no recorded cost\./)).toBeVisible();
  });

  it('keeps a bar for a cost too small to see, and few labels for a month', () => {
    const costs = Object.fromEntries(
      Array.from({ length: 31 }, (_, index) => [addDays(FIRST, index), index === 0 ? 1 : 900_000]),
    );
    const { container } = show(costs, addDays(FIRST, 30));

    expect(bars(container)).toHaveLength(31);
    expect(Number.parseFloat(bars(container)[0]?.getAttribute('height') ?? '')).toBeGreaterThan(0);
    const labels = Array.from(container.querySelectorAll('[data-axis=days] text'));
    expect(labels.length).toBeLessThanOrEqual(4);
    expect(labels[0]).toHaveTextContent('1 Dec');
  });

  it('writes no inline style, which the page would refuse', () => {
    const { container } = show({ [FIRST]: 50_000, '2026-12-03': 100_000 }, '2026-12-03');

    expect(container.innerHTML).not.toMatch(/style=|<style/);
  });
});
