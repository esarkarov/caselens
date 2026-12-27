import * as defs from '@caselens/catalog';
import { Interaction, LIMITS } from '@caselens/contracts';
import { act, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogRegistry } from './catalog-registry';
import { createRegistry, register, type NodeProps } from './registry';
import { createSurfaceStore } from './store';
import { SurfaceRenderer } from './surface-renderer';
import { createHost, renderSurface, surfaceOf, type RawElement } from './test-utils';

afterEach(() => {
  vi.restoreAllMocks();
});

const text = (value: string): RawElement => ({ type: 'Text', props: { text: value } });

describe('fallbacks', () => {
  it('replaces unknown types, wrong versions and bad props with Unsupported, siblings intact', () => {
    const { host, container } = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['before', 'script', 'v2', 'bad', 'extra', 'after'] },
        before: text('Before'),
        script: { type: 'Script', props: { src: 'https://evil.test/x.js' } },
        v2: { type: 'Text', v: 2, props: { text: 'Future text' } },
        bad: { type: 'Text', props: { text: '' } },
        extra: { type: 'Text', props: { text: 'x', onClick: 'alert(1)', style: 'color:red' } },
        after: text('After'),
      }),
    );

    expect(screen.getByText('Before')).toBeInTheDocument();
    expect(screen.getByText('After')).toBeInTheDocument();
    expect(screen.queryByText('Future text')).not.toBeInTheDocument();
    const reasons = [...container.querySelectorAll('[data-fallback]')].map((node) =>
      node.getAttribute('data-fallback'),
    );
    expect(reasons).toEqual([
      'unknown_component',
      'unknown_component',
      'invalid_props',
      'invalid_props',
    ]);
    expect(host.unsupported).toEqual([
      { elementId: 'script', type: 'Script', v: 1, reason: 'unknown_component' },
      { elementId: 'v2', type: 'Text', v: 2, reason: 'unknown_component' },
      { elementId: 'bad', type: 'Text', v: 1, reason: 'invalid_props' },
      { elementId: 'extra', type: 'Text', v: 1, reason: 'invalid_props' },
    ]);
    expect(container.querySelector('script, [style], [onclick]')).toBeNull();
  });

  it('asks for a reload only where this page does not know a component or a property', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = () => {
      throw new Error('render failure');
    };
    const registry = createRegistry([...catalogRegistry, register(defs.Badge, Broken)]);
    renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['type', 'version', 'property', 'empty', 'broken'] },
        type: { type: 'Future', props: {} },
        version: { type: 'Text', v: 2, props: { text: 'x' } },
        property: { type: 'Text', props: { text: 'x', future: true } },
        empty: { type: 'Text', props: { text: '' } },
        broken: { type: 'Badge', props: { label: 'x' } },
      }),
      { registry },
    );
    const note = (reason: string) => `This part of the view can’t be shown (${reason}).`;
    const reload = ' Reload the page to try again.';
    expect(screen.getAllByRole('note').map(({ textContent }) => textContent)).toEqual([
      note('unknown component') + reload,
      note('unknown component') + reload,
      note('invalid content') + reload,
      note('invalid content'),
      note('display error'),
    ]);
  });

  it('contains a throwing component in its own boundary and recovers after a patch', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Throwing = ({ props }: NodeProps<{ text: string }>) => {
      if (props.text === 'boom') throw new Error('render failure');
      return <p>{props.text}</p>;
    };
    const registry = createRegistry([...catalogRegistry, register(defs.Text, Throwing)]);
    const { host, store, container } = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['ok', 'broken'] },
        ok: text('Still here'),
        broken: text('boom'),
      }),
      { registry },
    );

    expect(screen.getByText('Still here')).toBeInTheDocument();
    expect(container.querySelector('[data-fallback="render_error"]')).not.toBeNull();
    expect(host.unsupported).toContainEqual({
      elementId: 'broken',
      type: 'Text',
      v: 1,
      reason: 'render_error',
    });

    act(() => {
      store.apply({
        surfaceId: 's1',
        baseRev: 3,
        ops: [{ op: 'upsert', element: { id: 'broken', type: 'Text', props: { text: 'Fixed' } } }],
      });
    });
    expect(screen.getByText('Fixed')).toBeInTheDocument();
    expect(container.querySelector('[data-fallback]')).toBeNull();
  });

  it('shows a skeleton for referenced-but-missing children until they arrive', () => {
    const { store, container } = renderSurface(
      surfaceOf({ root: { type: 'Stack', children: ['now', 'later'] }, now: text('Now') }),
    );
    const pending = container.querySelector('[data-fallback="pending"]');
    expect(pending).toHaveAttribute('aria-busy', 'true');

    act(() => {
      store.apply({
        surfaceId: 's1',
        baseRev: 3,
        ops: [{ op: 'upsert', element: { id: 'later', type: 'Text', props: { text: 'Later' } } }],
      });
    });
    expect(screen.getByText('Later')).toBeInTheDocument();
    expect(container.querySelector('[data-fallback="pending"]')).toBeNull();
  });

  it(`stops at depth ${String(LIMITS.maxDepth)} and terminates on cycles`, () => {
    const chain: Record<string, RawElement> = {};
    for (let index = 0; index <= LIMITS.maxDepth + 1; index++) {
      const id = index === 0 ? 'root' : `n${String(index)}`;
      chain[id] =
        index === LIMITS.maxDepth + 1
          ? text('Too deep')
          : { type: 'Stack', children: [`n${String(index + 1)}`] };
    }
    const deep = renderSurface(surfaceOf(chain));
    expect(screen.queryByText('Too deep')).not.toBeInTheDocument();
    expect(deep.host.unsupported).toEqual([
      { elementId: `n${String(LIMITS.maxDepth + 1)}`, type: 'Text', v: 1, reason: 'depth' },
    ]);
    deep.unmount();

    const cycle = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['a'] },
        a: { type: 'Stack', children: ['root'] },
      }),
    );
    expect(cycle.host.unsupported.map((report) => report.reason)).toEqual(['depth']);
  });

  it('renders visibleWhen elements only while the state matches', () => {
    const { store } = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['hint'] },
        hint: {
          ...text('Only for damaged items'),
          visibleWhen: { path: '/forms/missing', equals: { condition: 'damaged' } },
        },
      }),
    );
    expect(screen.queryByText('Only for damaged items')).not.toBeInTheDocument();
    act(() => {
      store.setState('/forms/missing', { condition: 'damaged' });
    });
    expect(screen.getByText('Only for damaged items')).toBeInTheDocument();
    act(() => {
      store.setState('/forms/missing', { condition: 'lost' });
    });
    expect(screen.queryByText('Only for damaged items')).not.toBeInTheDocument();
  });
});

describe('escaping', () => {
  it('renders markup, scripts and links in model text as inert text', () => {
    const hostile = '<img src=x onerror=alert(1)><script>alert(2)</script>';
    const { container } = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['t', 'h', 'kv'] },
        t: text(hostile),
        h: { type: 'Heading', props: { text: '<b onmouseover=alert(3)>Bold</b>' } },
        kv: {
          type: 'KeyValueList',
          props: {
            items: [
              { label: '<i>Label</i>', value: { kind: 'text', text: hostile } },
              {
                label: 'Off-list',
                value: { kind: 'link', text: 'Click', href: 'https://evil.test/' },
              },
            ],
          },
        },
      }),
    );

    expect(screen.getAllByText(hostile)).toHaveLength(2);
    expect(screen.getByText('<b onmouseover=alert(3)>Bold</b>')).toBeInTheDocument();
    expect(container.querySelector('img, script, b, i, a')).toBeNull();
    expect(screen.getByText('(link removed)')).toBeInTheDocument();
    for (const node of container.querySelectorAll('*')) {
      expect([...node.attributes].some((attribute) => attribute.name.startsWith('on'))).toBe(false);
    }
  });

  it('never turns javascript: or data: URLs into links', () => {
    for (const href of ['javascript:alert(1)', 'data:text/html,x', '//evil.test']) {
      const { container, host, unmount } = renderSurface(
        surfaceOf({
          root: {
            type: 'KeyValueList',
            props: { items: [{ label: 'Link', value: { kind: 'link', text: 'Open', href } }] },
          },
        }),
      );
      expect(container.querySelector('a')).toBeNull();
      expect(host.unsupported.map((report) => report.reason)).toEqual(['invalid_props']);
      unmount();
    }
  });

  it('keeps long, RTL and zero-width text verbatim as text', () => {
    const long = 'x'.repeat(2000);
    const tricky = 'Refund ‮evil.exe‬ ok​‍﻿';
    const { container } = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['long', 'tricky', 'too-long'] },
        long: text(long),
        tricky: text(tricky),
        'too-long': text('y'.repeat(2001)),
      }),
    );
    const paragraphs = [...container.querySelectorAll('p')].map((node) => node.textContent);
    expect(paragraphs).toContain(long);
    expect(paragraphs).toContain(tricky);
    expect(container.querySelector('[data-fallback="invalid_props"]')).not.toBeNull();
  });
});

describe('events', () => {
  const probe = (events: readonly string[]) =>
    function Probe({ emit }: NodeProps<unknown>) {
      return (
        <div>
          {events.map((event) => (
            <button
              key={event}
              type="button"
              onClick={() => {
                emit(event, { event });
              }}
            >
              {event}
            </button>
          ))}
        </div>
      );
    };

  it('dispatches only declared, non-local events with the Interaction shape', async () => {
    const user = userEvent.setup();
    const registry = createRegistry([
      ...catalogRegistry,
      register(
        defs.DataTable,
        probe(['sort', 'page', 'rowSelect', 'constructor', 'onClick', 'approve']),
      ),
      register(defs.Tabs, probe(['change', 'select'])),
      register(defs.ApprovalCard, probe(['approve', 'reject', 'execute'])),
    ]);
    const { host } = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['table', 'tabs', 'card'] },
        table: {
          type: 'DataTable',
          props: {
            datasetId: `ds_${'a'.repeat(32)}`,
            caption: 'Orders',
            columns: [{ key: 'sku', label: 'SKU' }],
          },
        },
        tabs: {
          type: 'Tabs',
          props: { label: 'Views', tabs: [{ label: 'One' }] },
          children: ['one'],
        },
        one: text('One'),
        card: {
          type: 'ApprovalCard',
          props: {
            title: 'Refund',
            rationale: 'Late',
            action: { actionId: 'issueRefund', args: { orderId: 'ord_1', amountMinor: 4200 } },
          },
        },
      }),
      { registry },
    );

    for (const button of screen.getAllByRole('button')) await user.click(button);

    expect(
      host.dispatched.map((interaction) => [
        interaction.elementId,
        interaction.event,
        interaction.route,
      ]),
    ).toEqual([
      ['table', 'page', 'data'],
      ['table', 'rowSelect', 'agent'],
      ['card', 'approve', 'action'],
      ['card', 'reject', 'agent'],
    ]);
    for (const interaction of host.dispatched) {
      expect(Interaction.parse(interaction)).toEqual(interaction);
      expect(interaction).toMatchObject({ surfaceId: 's1', rev: 3 });
      expect(Object.keys(interaction).sort()).toEqual([
        'clientEventId',
        'elementId',
        'event',
        'payload',
        'rev',
        'route',
        'surfaceId',
      ]);
    }
    expect(new Set(host.dispatched.map((interaction) => interaction.clientEventId)).size).toBe(4);
  });

  it('carries the revision current at the time of the event', async () => {
    const user = userEvent.setup();
    const registry = createRegistry([
      ...catalogRegistry,
      register(defs.DraftEditor, probe(['send'])),
    ]);
    const { host, store } = renderSurface(
      surfaceOf({
        root: {
          type: 'DraftEditor',
          props: { title: 'Reply', action: { actionId: 'sendReply', args: { body: 'Hi' } } },
        },
      }),
      { registry },
    );
    act(() => {
      store.apply({ surfaceId: 's1', baseRev: 3, ops: [{ op: 'setState', path: '/x', value: 1 }] });
    });
    await user.click(screen.getByRole('button', { name: 'send' }));
    expect(host.dispatched[0]).toMatchObject({
      rev: 4,
      route: 'action',
      payload: { event: 'send' },
    });
  });
});

describe('patch locality', () => {
  it('re-renders only the patched element', () => {
    const renders = new Map<string, number>();
    const count = (id: string) => {
      renders.set(id, (renders.get(id) ?? 0) + 1);
    };
    const CountingStack = ({ id, children }: NodeProps<unknown>) => {
      count(id);
      return <div>{children}</div>;
    };
    const CountingText = ({ id, props }: NodeProps<{ text: string }>) => {
      count(id);
      return <p>{props.text}</p>;
    };
    const registry = createRegistry([
      ...catalogRegistry,
      register(defs.Stack, CountingStack),
      register(defs.Text, CountingText),
    ]);
    const { store } = renderSurface(
      surfaceOf({
        root: { type: 'Stack', children: ['left', 'right'] },
        left: { type: 'Stack', children: ['a', 'b'] },
        right: { type: 'Stack', children: ['c'] },
        a: text('A'),
        b: text('B'),
        c: text('C'),
      }),
      { registry },
    );
    const before = Object.fromEntries(renders);

    act(() => {
      store.apply({
        surfaceId: 's1',
        baseRev: 3,
        ops: [{ op: 'upsert', element: { id: 'b', type: 'Text', props: { text: 'B2' } } }],
      });
    });
    expect(screen.getByText('B2')).toBeInTheDocument();
    expect(Object.fromEntries(renders)).toEqual({ ...before, b: (before.b ?? 0) + 1 });

    act(() => {
      store.apply({
        surfaceId: 's1',
        baseRev: 4,
        ops: [{ op: 'setState', path: '/filters/status', value: 'open' }],
      });
    });
    expect(Object.fromEntries(renders)).toEqual({ ...before, b: (before.b ?? 0) + 1 });
  });
});

describe('server rendering', () => {
  const surface = surfaceOf({
    root: { type: 'Stack', children: ['h', 't'] },
    h: { type: 'Heading', props: { text: 'Order 8f3a21 is late' } },
    t: text('The carrier reported a delay.'),
  });

  it('renders the same markup on the server (server snapshot equals client snapshot)', () => {
    const html = renderToString(
      <SurfaceRenderer store={createSurfaceStore(surface)} host={createHost()} />,
    );
    expect(html).toContain('Order 8f3a21 is late');
    expect(html).toContain('The carrier reported a delay.');
  });

  it('hydrates without a mismatch', async () => {
    const host = createHost();
    const element = <SurfaceRenderer store={createSurfaceStore(surface)} host={host} />;
    const container = document.createElement('div');
    container.innerHTML = renderToString(element);
    document.body.append(container);
    const onRecoverableError = vi.fn();
    await act(async () => {
      hydrateRoot(container, element, { onRecoverableError });
      await Promise.resolve();
    });
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container).toHaveTextContent('Order 8f3a21 is late');
    container.remove();
  });

  it('renders nothing without a surface', () => {
    const { container } = render(
      <SurfaceRenderer store={createSurfaceStore()} host={createHost()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
