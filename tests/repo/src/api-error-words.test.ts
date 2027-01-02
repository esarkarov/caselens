import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

/**
 * The web app recognises a refused CSRF token and the reason of a denied action by the words of the
 * API, because the contract has no code for them. Other words in the API would change no status and
 * fail no other test, but the page would give the wrong advice.
 */
const read = (file: string) => readFileSync(path.join(REPO_ROOT, file), 'utf8');

const API_ERRORS = read('apps/api/src/platform/errors/index.ts');
const WEB_CHECKS = read('apps/web/src/shared/api/error-checks.ts');

describe('the words of the API that the web app reads', () => {
  it.each([
    ['NOT_VERIFIED_MESSAGE', (words: string) => `super('forbidden', 403, '${words}')`],
    [
      'DENIAL_PREFIX',
      (words: string) => `new AppError('action_denied', 403, \`${words}\${reason}\`)`,
    ],
  ])('%s is what the API sends', (constant, inTheApi) => {
    const words = new RegExp(`const ${constant} = '([^']+)';`).exec(WEB_CHECKS)?.[1];
    if (words === undefined) throw new Error(`${constant} was not found`);
    expect(API_ERRORS).toContain(inTheApi(words));
  });
});
