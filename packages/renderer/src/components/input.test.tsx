import type { JsonObject } from '@caselens/contracts';
import { act, screen } from '@testing-library/react';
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

  describe('a form is marked for the host', () => {
    const formView = (state: JsonObject = {}, rev = 1) =>
      surfaceOf(
        {
          root: {
            type: 'Form',
            props: {
              title: 'Missing facts',
              statePath: '/facts',
              fields: [
                { kind: 'text', name: 'hub', label: 'Hub' },
                { kind: 'checkbox', name: 'photos', label: 'Photos attached' },
              ],
            },
          },
        },
        { state, rev },
      );
    const mark = () =>
      document.querySelector('[data-unsent-form]')?.getAttribute('data-unsent-form') ?? null;
    const hub = () => screen.getByLabelText('Hub');

    it('only while its values differ from those it was shown with', async () => {
      const user = userEvent.setup();
      renderSurface(formView({ facts: { hub: 'East' } }));
      expect(mark()).toBeNull();

      await user.type(hub(), '!');
      expect(mark()).toBe(JSON.stringify({ hub: 'East!', photos: false }));
      await user.type(hub(), '{Backspace}');
      expect(mark()).toBeNull();
      await user.click(screen.getByLabelText('Photos attached'));
      expect(mark()).toBe(JSON.stringify({ hub: 'East', photos: true }));
    });

    it('also after Submit, because the host may not have sent the values', async () => {
      const user = userEvent.setup();
      const { host, store } = renderSurface(formView());
      await user.type(hub(), 'East');
      await user.click(screen.getByRole('button', { name: 'Submit' }));

      expect(mark()).toBe(JSON.stringify(host.dispatched[0]?.payload));
      await user.clear(hub());
      expect(mark()).toBeNull();
      await user.type(hub(), 'West');
      expect(mark()).toBe(JSON.stringify({ hub: 'West', photos: false }));

      await user.clear(hub());
      act(() => {
        store.replace(formView({ facts: { hub: 'North' } }, 2));
      });
      expect(mark()).toBe(JSON.stringify({ hub: null, photos: false }));
    });

    it('no longer once the server gave the form its values', async () => {
      const user = userEvent.setup();
      const { store } = renderSurface(formView());
      await user.type(hub(), 'East');
      await user.click(screen.getByRole('button', { name: 'Submit' }));
      act(() => {
        store.replace(formView({}, 2));
      });
      expect(hub()).toHaveValue('');
      expect(mark()).toBeNull();
    });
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
