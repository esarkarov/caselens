import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  REPO_ROOT,
  fileName,
  normalizePath,
  readPayload,
  relativeToRoot,
  resolvePath,
} from './hook-io.mjs';

const EXTENSIONS = new Set([
  '.cjs',
  '.css',
  '.js',
  '.json',
  '.md',
  '.mjs',
  '.ts',
  '.tsx',
  '.yaml',
  '.yml',
]);
const PROTECTED =
  /(^|\/)(node_modules|migrations|__snapshots__)(\/|$)|\.snap$|(^|\/)pnpm-lock\.yaml$/;
const MAX_BYTES = 200_000;

/**
 * Formats one file with the repository's Prettier settings and ignore files.
 * @param {string} file real path inside the repository
 * @returns {Promise<boolean>} whether the file changed
 */
async function format(file) {
  const require = createRequire(`${REPO_ROOT}/package.json`);
  const loaded = await import(pathToFileURL(require.resolve('prettier')).href);
  /** @type {typeof import('prettier')} */
  const prettier = loaded.default ?? loaded;
  const { ignored, inferredParser } = await prettier.getFileInfo(file, {
    ignorePath: [path.resolve(REPO_ROOT, '.gitignore'), path.resolve(REPO_ROOT, '.prettierignore')],
  });
  if (ignored || inferredParser === null) return false;
  const source = readFileSync(file, 'utf8');
  const options = await prettier.resolveConfig(file);
  const formatted = await prettier.format(source, { ...options, filepath: file });
  if (formatted === source) return false;
  writeFileSync(file, formatted);
  return true;
}

let relative = null;
try {
  const { tool_name: tool, tool_input: input, cwd } = await readPayload();
  const target = input['file_path'];
  if ((tool === 'Edit' || tool === 'Write') && typeof target === 'string' && target !== '') {
    const file = realpathSync(resolvePath(normalizePath(cwd), target));
    relative = relativeToRoot(normalizePath(file));
    if (
      relative !== null &&
      EXTENSIONS.has(path.extname(file).toLowerCase()) &&
      !PROTECTED.test(relative.toLowerCase()) &&
      !fileName(file).startsWith('.env') &&
      statSync(file).size <= MAX_BYTES &&
      (await format(file))
    ) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PostToolUse',
            additionalContext: `format-edited: Prettier reformatted ${relative}. Read it again before the next edit.`,
          },
        }),
      );
    }
  }
} catch {
  process.stderr.write(`format-edited: did not format ${relative ?? 'the edited file'}\n`);
}
