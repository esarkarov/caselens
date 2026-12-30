import { expect, it } from 'vitest';

import { Credentials } from './credentials';

it('gives both fields as they were typed, and nothing else', () => {
  const typed = { email: ' Someone@harbor.example ', password: ' with spaces ' };

  expect(Credentials.parse(typed)).toEqual(typed);
  expect(Credentials.safeParse({ ...typed, remember: true }).success).toBe(false);
});

it('never repeats the password in a problem', () => {
  const typed = { email: 1, password: 'a-synthetic-password' };

  expect(JSON.stringify(Credentials.safeParse(typed).error)).not.toContain(typed.password);
});
