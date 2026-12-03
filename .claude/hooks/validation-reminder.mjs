import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';

import {
  isAbsolutePath,
  normalizePath,
  readInput,
  relativeToRoot,
  resolvePath,
} from './hook-io.mjs';

const MARKS = 'caselens-validation.log';
const CODE = /\.(c|m)?(j|t)sx?$|\.(css|json|sql|ya?ml)$/i;
const CHECK =
  /\bpnpm(\s+(run|exec|-r|--silent|--filter[= ]\S+|-F\s+\S+))*\s+(build|check:boundaries|eslint|lint|test(:e2e|:integration)?|tsc|typecheck|vitest)(?=$|[\s;&|"'])/;

/**
 * @param {Record<string, unknown>} payload a PostToolUse or PostToolUseFailure payload
 * @returns {'edit' | 'check' | null} what this call means for the reminder
 */
function markOf(payload) {
  const input = Object(payload['tool_input']);
  const tool = payload['tool_name'];
  if (tool === 'Bash' || tool === 'PowerShell') {
    return typeof input.command === 'string' && CHECK.test(input.command) ? 'check' : null;
  }
  if (tool !== 'Edit' && tool !== 'Write') return null;
  const { file_path: target } = input;
  const cwd = payload['cwd'];
  if (typeof target !== 'string' || typeof cwd !== 'string' || !isAbsolutePath(cwd)) return null;
  const relative = relativeToRoot(resolvePath(normalizePath(cwd), target));
  return relative !== null && CODE.test(relative) ? 'edit' : null;
}

/** @param {string} file */
function readMarks(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

try {
  const payload = /** @type {Record<string, unknown>} */ (Object(await readInput()));
  const scratch = payload['scratchpad_dir'];
  if (typeof scratch === 'string' && isAbsolutePath(scratch)) {
    const file = `${normalizePath(scratch)}/${MARKS}`;
    const event = payload['hook_event_name'];
    if (event === 'PostToolUse' || event === 'PostToolUseFailure') {
      const mark = markOf(payload);
      if (mark !== null) {
        mkdirSync(normalizePath(scratch), { recursive: true });
        appendFileSync(file, `${mark}\n`);
      }
    } else if (event === 'Stop') {
      const marks = readMarks(file);
      const settled = Math.max(marks.lastIndexOf('check'), marks.lastIndexOf('reminded'));
      const edits = marks.slice(settled + 1).filter((mark) => mark === 'edit').length;
      const waiting =
        Array.isArray(payload['background_tasks']) && payload['background_tasks'].length > 0;
      if (edits > 0 && payload['stop_hook_active'] !== true && !waiting) {
        appendFileSync(file, 'reminded\n');
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'Stop',
              additionalContext: `validation-reminder: ${String(edits)} code edits and no check run since. Run the narrowest relevant check (verify-change), or say in your answer what is not verified. You are reminded once.`,
            },
          }),
        );
      }
    }
  }
} catch {
  process.stderr.write('validation-reminder: skipped\n');
}
