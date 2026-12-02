import type { z } from 'zod';

import { validationFailed } from '../errors';

export type InputPart = 'params' | 'query' | 'body' | 'headers';

export function parseInput<T extends z.ZodType>(schema: T, value: unknown, part: InputPart) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.length > 0 ? `/${issue.path.map(String).join('/')}` : '',
    message: issue.message,
  }));
  throw validationFailed(`Invalid request ${part}`, issues);
}

export function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodeCursor<T extends z.ZodType>(schema: T, cursor: string): z.infer<T> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw validationFailed('Invalid request query', [
      { path: '/cursor', message: 'Invalid cursor' },
    ]);
  }
  const result = schema.safeParse(decoded);
  if (!result.success) {
    throw validationFailed('Invalid request query', [
      { path: '/cursor', message: 'Invalid cursor' },
    ]);
  }
  return result.data;
}
