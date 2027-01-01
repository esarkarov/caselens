import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { expectNoSeriousA11yViolations, renderSurface, surfaceOf } from '../test-utils';

describe('input components', () => {
  it('Form validates, writes values to state at statePath and emits submit to the agent', async () => {
    const user = userEvent.setup();
    const { container, host, store } = renderSurface(
      surfaceOf(
        {
          root: {
            type: 'Form',
            props: {
              title: 'Missing facts',
              statePath: '/forms/missing',
              fields: [
                { kind: 'date', name: 'deliveredOn', label: 'Delivered on', required: true },
                {
                  kind: 'number',
                  name: 'boxes',
                  label: 'Boxes',
                  integer: true,
                  min: 1,
                  help: 'As shown on the label',
                },
                {
                  kind: 'select',
                  name: 'condition',
                  label: 'Condition',
                  options: [{ value: 'damaged', label: 'Damaged' }],
                },
                { kind: 'checkbox', name: 'photos', label: 'Photos attached' },
              ],
            },
          },
        },
        { state: { forms: { missing: { boxes: 2 } } } },
      ),
    );
    expect(screen.getByRole('form', { name: 'Missing facts' })).toBeInTheDocument();
    expect(screen.getByLabelText('Boxes')).toHaveValue(2);

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Check 1 field below.');
    expect(screen.getByLabelText(/Delivered on/)).toHaveFocus();
    expect(screen.getByLabelText(/Delivered on/)).toHaveAttribute('aria-invalid', 'true');
    expect(host.dispatched).toEqual([]);

    await user.type(screen.getByLabelText(/Delivered on/), '2026-11-27');
    await user.selectOptions(screen.getByLabelText('Condition'), 'damaged');
    await user.click(screen.getByLabelText('Photos attached'));
    await user.click(screen.getByRole('button', { name: 'Submit' }));

    const values = { deliveredOn: '2026-11-27', boxes: 2, condition: 'damaged', photos: true };
    expect(store.get()?.state).toEqual({ forms: { missing: values } });
    expect(
      host.dispatched.map((interaction) => [
        interaction.event,
        interaction.route,
        interaction.payload,
      ]),
    ).toEqual([['submit', 'agent', values]]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Nothing is done until the result is shown.',
    );
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(host.dispatched).toHaveLength(1);
    await expectNoSeriousA11yViolations(container);
  });

  it('FilterBar writes filters to state and emits apply', async () => {
    const user = userEvent.setup();
    const { container, host, store } = renderSurface(
      surfaceOf({
        root: {
          type: 'FilterBar',
          props: {
            label: 'Filter orders',
            statePath: '/filters',
            filters: [
              {
                kind: 'select',
                name: 'status',
                label: 'Status',
                options: [{ value: 'shipped', label: 'Shipped' }],
              },
              { kind: 'text', name: 'sku', label: 'SKU' },
            ],
          },
        },
      }),
    );
    expect(screen.getByRole('search', { name: 'Filter orders' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Status'), 'shipped');
    await user.type(screen.getByLabelText('SKU'), 'SKU-9{Enter}');
    expect(store.get()?.state).toEqual({ filters: { status: 'shipped', sku: 'SKU-9' } });
    expect(host.dispatched.map((interaction) => [interaction.event, interaction.route])).toEqual([
      ['apply', 'agent'],
    ]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Nothing is done until the result is shown.',
    );
    await user.type(screen.getByLabelText('SKU'), '{Enter}');
    expect(host.dispatched).toHaveLength(1);
    await expectNoSeriousA11yViolations(container);
  });
});
