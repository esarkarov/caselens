import { LIMITS } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { COMPONENTS, catalog } from './catalog';
import { SAMPLE_PROPS, singleComponentSurface, surfaceOf } from './test-surfaces';

const validate = (input: unknown) => catalog.validateSurface(input);
const rootOnly = (type: string, props: unknown) => surfaceOf({ root: { type, props } });
const issueCodes = (input: unknown) => {
  const result = validate(input);
  return result.ok ? [] : result.issues.map((issue) => issue.code);
};

describe('validateSurface', () => {
  it('accepts a valid surface, applies defaults and keeps markup as plain data', () => {
    const result = validate(
      surfaceOf({
        root: { type: 'Stack', children: ['t1'] },
        t1: { type: 'Text', props: { text: '<img src=x onerror=alert(1)>' } },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.elements.root).toMatchObject({ v: 1, props: { direction: 'column' } });
    expect(result.value.elements.t1?.props).toEqual({
      text: '<img src=x onerror=alert(1)>',
      tone: 'default',
      size: 'md',
    });
    expect(result.value.state).toEqual({});
  });

  it.each(COMPONENTS.map((def) => [def.type]))('accepts a sample %s', (type) => {
    const result = validate(singleComponentSurface(type, SAMPLE_PROPS[type]));
    expect(result.ok ? [] : result.issues).toEqual([]);
  });

  it('rejects unknown components and unknown versions', () => {
    expect(issueCodes(rootOnly('Script', {}))).toContain('unknown_component');
    expect(issueCodes(surfaceOf({ root: { type: 'Text', v: 2, props: { text: 'x' } } }))).toEqual([
      'unknown_component',
    ]);
  });

  it.each([
    ['onClick', 'alert(1)'],
    ['style', 'color:red'],
    ['className', 'bg-red-500'],
    ['dangerouslySetInnerHTML', { __html: '<b>x</b>' }],
    ['href', 'javascript:alert(1)'],
  ])('rejects (does not ignore) the forbidden prop %s', (key, value) => {
    const result = validate(rootOnly('Text', { text: 'x', [key]: value }));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.issues[0]).toMatchObject({
      path: '/elements/root/props',
      code: 'unrecognized_keys',
    });
  });

  it('rejects unknown envelope keys', () => {
    expect(validate({ ...rootOnly('Text', { text: 'x' }), script: 'x' }).ok).toBe(false);
    expect(
      validate(surfaceOf({ root: { type: 'Text', props: { text: 'x' }, onLoad: 'x' } })).ok,
    ).toBe(false);
  });

  it('enforces child policies', () => {
    expect(
      issueCodes(
        surfaceOf({
          root: { type: 'Text', props: { text: 'x' }, children: ['a'] },
          a: { type: 'Text', props: { text: 'y' } },
        }),
      ),
    ).toContain('children_not_allowed');
    expect(
      issueCodes(
        surfaceOf({
          root: { type: 'Tabs', props: SAMPLE_PROPS.Tabs, children: ['a', 'b'] },
          a: { type: 'Text', props: { text: 'a' } },
          b: { type: 'Text', props: { text: 'b' } },
        }),
      ),
    ).toContain('children_mismatch');
  });

  it('rejects a catalog version it does not serve', () => {
    expect(
      issueCodes(surfaceOf({ root: { type: 'Stack' } }, { catalogVersion: '2020.01' })),
    ).toEqual(['catalog_version']);
  });

  it('rejects action ids outside the catalogue and drafts whose body is not the action', () => {
    const card = SAMPLE_PROPS.ApprovalCard as { action: object };
    expect(
      validate(
        rootOnly('ApprovalCard', { ...card, action: { actionId: 'deleteAccount', args: {} } }),
      ).ok,
    ).toBe(false);
    expect(
      validate(
        rootOnly('DraftEditor', {
          title: 'Reply',
          action: { actionId: 'issueRefund', args: { body: 'x' } },
        }),
      ).ok,
    ).toBe(false);
  });

  it('accepts only the server-held row count as a Metric measure', () => {
    const metric = (measure: unknown) =>
      validate(singleComponentSurface('Metric', { ...SAMPLE_PROPS.Metric, measure })).ok;
    expect(metric({ kind: 'count' })).toBe(true);
    expect(metric({ kind: 'sum', field: 'amount' })).toBe(false);
    expect(metric({ kind: 'max', field: 'amount', format: 'money' })).toBe(false);
    expect(metric({ kind: 'count', format: 'number' })).toBe(false);
  });

  it('caps the number of reported issues', () => {
    const elements: Record<string, { type: string; children?: string[] }> = {
      root: { type: 'Stack', children: [] },
    };
    for (let i = 0; i < 40; i++) elements[`x${String(i)}`] = { type: 'Script' };
    const result = validate(surfaceOf(elements));
    expect(!result.ok && result.issues.length).toBe(20);
  });
});

describe('limits', () => {
  it(`rejects strings longer than ${String(LIMITS.maxStringLength)} characters`, () => {
    const long = 'x'.repeat(LIMITS.maxStringLength + 1);
    expect(validate(surfaceOf({ root: { type: 'Stack' } }, { state: { note: long } })).ok).toBe(
      false,
    );
    expect(validate(rootOnly('Text', { text: 'x'.repeat(2001) })).ok).toBe(false);
  });

  it(`rejects more than ${String(LIMITS.maxChildren)} children`, () => {
    const children = Array.from({ length: LIMITS.maxChildren + 1 }, (_, i) => `c${String(i)}`);
    const elements: Record<string, { type: string; props?: object; children?: string[] }> = {
      root: { type: 'Stack', children },
    };
    for (const id of children) elements[id] = { type: 'Badge', props: { label: id } };
    expect(validate(surfaceOf(elements)).ok).toBe(false);
  });

  it(`rejects a patch with more than ${String(LIMITS.maxOpsPerPatch)} ops`, () => {
    const op = { op: 'setState', path: '/a', value: 1 };
    const patch = (count: number) => ({
      surfaceId: 's1',
      baseRev: 0,
      ops: Array.from({ length: count }, () => op),
    });
    expect(catalog.validatePatch(patch(LIMITS.maxOpsPerPatch)).ok).toBe(true);
    expect(catalog.validatePatch(patch(LIMITS.maxOpsPerPatch + 1)).ok).toBe(false);
  });

  it('reports hostile nesting instead of overflowing the stack', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 100_000; i++) deep = [deep];
    const result = validate(surfaceOf({ root: { type: 'Stack' } }, { state: { deep } }));
    expect(!result.ok && result.issues[0]?.code).toBe('too_deep_json');
  });
});

describe('describeForModel', () => {
  it('lists the 17 components with strict generated JSON Schema and event routes', () => {
    const described = catalog.describeForModel();
    expect(described.map((entry) => entry.type)).toEqual([
      'Stack',
      'Grid',
      'Card',
      'Tabs',
      'Heading',
      'Text',
      'Badge',
      'KeyValueList',
      'PolicyCitation',
      'DataTable',
      'Timeline',
      'Metric',
      'Form',
      'FilterBar',
      'ApprovalCard',
      'DraftEditor',
      'WeekdayCount',
    ]);
    expect(described.some((entry) => entry.type === 'Unsupported')).toBe(false);
    for (const entry of described) expect(entry.propsSchema.additionalProperties).toBe(false);
    expect(described.find((entry) => entry.type === 'DataTable')?.events).toEqual({
      sort: 'local',
      page: 'data',
      rowSelect: 'agent',
    });
  });
});
