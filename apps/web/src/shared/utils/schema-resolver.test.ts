import type { FieldValues, ResolverOptions } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { schemaResolver } from './schema-resolver';

const options: ResolverOptions<FieldValues> = {
  fields: {},
  shouldUseNativeValidation: false,
};
const refusing = (...issues: { path: PropertyKey[]; message: string }[]) => ({
  safeParse: () => ({
    success: false as const,
    error: { issues: issues.map((issue) => ({ code: 'custom', ...issue })) },
  }),
});

describe('schemaResolver', () => {
  it('gives the output of the schema, not the values of the fields', () => {
    const schema = {
      safeParse: (input: unknown) => ({ success: true as const, data: { read: input } }),
    };

    expect(schemaResolver(schema)({ day: '1' }, undefined, options)).toEqual({
      values: { read: { day: '1' } },
      errors: {},
    });
  });

  it('keeps the first problem of each field', () => {
    const schema = refusing(
      { path: ['day'], message: 'First.' },
      { path: ['day'], message: 'Second.' },
      { path: ['month'], message: 'Other.' },
    );

    expect(schemaResolver(schema)({ day: '' }, undefined, options)).toEqual({
      values: {},
      errors: {
        day: { type: 'custom', message: 'First.' },
        month: { type: 'custom', message: 'Other.' },
      },
    });
  });

  it('never lets a form through for a problem that names no field', () => {
    expect(
      schemaResolver(refusing({ path: [], message: 'All.' }))({ day: '' }, undefined, options),
    ).toEqual({ values: {}, errors: { root: { type: 'custom', message: 'All.' } } });
  });
});
