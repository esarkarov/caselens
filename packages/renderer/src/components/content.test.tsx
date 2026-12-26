import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  CLAUSE_ID,
  MISSING_CLAUSE_ID,
  createHost,
  expectNoSeriousA11yViolations,
  renderSurface,
  single,
} from '../test-utils';

describe('content components', () => {
  it('Heading renders the requested level', async () => {
    const { container } = renderSurface(
      single('Heading', { text: 'Order 8f3a21 is late', level: 3 }),
    );
    expect(
      screen.getByRole('heading', { level: 3, name: 'Order 8f3a21 is late' }),
    ).toBeInTheDocument();
    await expectNoSeriousA11yViolations(container);
  });

  it('Text states its tone in words, not only in color', async () => {
    const { container } = renderSurface(
      single('Text', { text: 'Refund exceeds your limit.', tone: 'warning' }),
    );
    expect(container.querySelector('p')).toHaveTextContent('Warning: Refund exceeds your limit.');
    await expectNoSeriousA11yViolations(container);
  });

  it('Badge shows its label', async () => {
    const { container } = renderSurface(single('Badge', { label: 'Late', tone: 'danger' }));
    expect(screen.getByText('Late')).toHaveClass('rounded-full');
    await expectNoSeriousA11yViolations(container);
  });

  it('KeyValueList formats typed values and drops off-list links', async () => {
    const { container } = renderSurface(
      single('KeyValueList', {
        title: 'Order facts',
        items: [
          { label: 'Order total', value: { kind: 'money', amountMinor: 4200, currency: 'USD' } },
          { label: 'Promised', value: { kind: 'date', value: '2026-11-20' } },
          { label: 'Items', value: { kind: 'number', value: 1200 } },
          { label: 'Policy', value: { kind: 'link', text: 'Refund policy', href: '/policies' } },
          {
            label: 'Help',
            value: { kind: 'link', text: 'Help', href: 'https://help.example.test/r' },
          },
          {
            label: 'Other',
            value: { kind: 'link', text: 'Elsewhere', href: 'https://evil.test/' },
          },
        ],
      }),
    );
    expect(screen.getByRole('region', { name: 'Order facts' })).toBeInTheDocument();
    expect(screen.getByText('42.00 USD')).toBeInTheDocument();
    expect(screen.getByText('20 Nov 2026')).toHaveAttribute('datetime', '2026-11-20');
    expect(screen.getByText('1,200')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Refund policy' })).toHaveAttribute(
      'href',
      '/policies',
    );
    expect(screen.getByRole('link', { name: 'Help' })).toHaveAttribute(
      'href',
      'https://help.example.test/r',
    );
    expect(screen.queryByRole('link', { name: 'Elsewhere' })).not.toBeInTheDocument();
    expect(screen.getByText('(link removed)')).toBeInTheDocument();
    await expectNoSeriousA11yViolations(container);
  });

  it('PolicyCitation loads the clause from the host and shows loading, found and not-found states', async () => {
    const found = renderSurface(
      single('PolicyCitation', { clauseId: CLAUSE_ID, note: 'Six days late.' }),
    );
    expect(screen.getByText('Loading policy clause…')).toBeInTheDocument();
    expect(await screen.findByText('Late delivery refunds')).toBeInTheDocument();
    expect(screen.getByText(/more than 5 business days late/)).toBeInTheDocument();
    expect(screen.getByText('Six days late.')).toBeInTheDocument();
    await expectNoSeriousA11yViolations(found.container);
    found.unmount();

    renderSurface(single('PolicyCitation', { clauseId: MISSING_CLAUSE_ID }));
    expect(await screen.findByText(/Policy clause not found/)).toBeInTheDocument();

    renderSurface(single('PolicyCitation', { clauseId: CLAUSE_ID }), {
      host: createHost({ resolvePolicyClause: () => Promise.reject(new Error('down')) }),
    });
    expect(await screen.findByText('The policy clause could not be loaded.')).toBeInTheDocument();
  });
});
