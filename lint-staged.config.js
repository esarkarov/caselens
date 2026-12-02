import path from 'node:path';

const PROTECTED =
  /(^|\/)(__snapshots__|migrations)\/|\.snap$|(^|\/)pnpm-lock\.yaml$|(^|\/)(dist|\.next|coverage|\.turbo)\//;

/**
 * @param {string[]} files absolute paths of the staged files
 * @returns {string} the files that may be formatted, quoted and relative to the repository root
 */
function selectArguments(files) {
  return files
    .map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'))
    .filter((file) => !PROTECTED.test(file))
    .map((file) => JSON.stringify(file))
    .join(' ');
}

/** @type {Record<string, (files: string[]) => string[]>} */
export default {
  '*.{ts,tsx,mts,cts,js,mjs,cjs}': (files) => {
    const args = selectArguments(files);
    return args === ''
      ? []
      : [`eslint --fix --no-warn-ignored ${args}`, `prettier --write --ignore-unknown ${args}`];
  },
  '*.{json,md,yml,yaml,css}': (files) => {
    const args = selectArguments(files);
    return args === '' ? [] : [`prettier --write --ignore-unknown ${args}`];
  },
};
