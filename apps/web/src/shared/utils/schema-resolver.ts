import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form';

/** What this needs of a Zod schema. */
interface FormSchema<Output> {
  readonly safeParse: (input: unknown) =>
    | { readonly success: true; readonly data: Output }
    | {
        readonly success: false;
        readonly error: {
          readonly issues: readonly {
            readonly code: string;
            readonly path: readonly PropertyKey[];
            readonly message: string;
          }[];
        };
      };
}

/** Lets a schema check a form without nested fields; each field keeps its first problem. */
export const schemaResolver =
  <Values extends FieldValues, Output>(
    schema: FormSchema<Output>,
  ): Resolver<Values, unknown, Output> =>
  (values) => {
    const checked = schema.safeParse(values);
    if (checked.success) return { values: checked.data, errors: {} };
    const problems = new Map<string, { type: string; message: string }>();
    for (const { code, path, message } of checked.error.issues) {
      const field = String(path[0] ?? 'root');
      if (!problems.has(field)) problems.set(field, { type: code, message });
    }
    return { values: {}, errors: Object.fromEntries(problems) as FieldErrors<Values> };
  };
