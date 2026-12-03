import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type FrontmatterValue = string | boolean | string[] | Record<string, string | boolean>;
export type Frontmatter = Record<string, FrontmatterValue>;

export const PROVENANCE = 'docs/claude-code/third-party-skills.md';

export const CASELENS_SKILLS = [
  'add-dependency',
  'architecture-review',
  'backend-domain-design',
  'code-review',
  'commit-plan',
  'database-design',
  'dependency-check',
  'dependency-evaluation',
  'documentation-maintenance',
  'fastify-api-design',
  'frontend-performance',
  'gate-a-review',
  'implement-feature',
  'nextjs-app-router',
  'phase-task',
  'react-component-design',
  'record-decision',
  'refactor',
  'refactoring',
  'review-change',
  'security-review',
  'test',
  'testing-strategy',
  'typescript-best-practices',
  'verify-change',
  'vertical-slice-design',
];

const SKILL_KEYS = new Set([
  'name',
  'description',
  'when_to_use',
  'argument-hint',
  'arguments',
  'disable-model-invocation',
  'user-invocable',
  'allowed-tools',
  'disallowed-tools',
  'model',
  'effort',
  'context',
  'agent',
  'background',
  'hooks',
  'paths',
  'shell',
  'metadata',
  'license',
  'compatibility',
]);
const THIRD_PARTY_KEYS = new Set([
  'name',
  'description',
  'disable-model-invocation',
  'license',
  'metadata',
]);

// Invisible, bidirectional, tag and control characters that can hide instructions.
const HIDDEN_RANGES: readonly (readonly [number, number])[] = [
  [0x00, 0x08],
  [0x0b, 0x0c],
  [0x0e, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x206f],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfff8],
  [0xe0000, 0xe007f],
  [0xe0100, 0xe01ef],
];

export function hasHiddenCharacter(text: string): boolean {
  return Array.from(text, (character) => character.codePointAt(0) ?? 0).some((point) =>
    HIDDEN_RANGES.some(([from, to]) => point >= from && point <= to),
  );
}
const DYNAMIC_CONTEXT = /(^|\s)!`[^`\n]+`|^\s*```!/m;
const FETCH_OR_INSTALL =
  /\b(curl|wget|Invoke-WebRequest|Invoke-RestMethod|npx|skills add|pip install|brew install|gh api)\b|\b(npm|pnpm|yarn|bun) (dlx|i|install|add)\b/;

function scalar(raw: string, line: string): string | boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(raw)) throw new Error(`unbalanced quotes: ${line}`);
    return raw.slice(1, -1).replaceAll("''", "'");
  }
  if (raw.startsWith('"')) return String(JSON.parse(raw));
  if (/^[[\]{}&*!|>%@`,#?:]/.test(raw) || /: | #|:$|\s$/.test(raw)) {
    throw new Error(`value needs quotes in YAML: ${line}`);
  }
  return raw;
}

/** Accepts only the YAML this repository writes: scalars, one level of list or map. */
export function parseFrontmatter(text: string): { data: Frontmatter; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error('no frontmatter block');
  const data: Frontmatter = {};
  let open: string | undefined;
  for (const line of (match[1] ?? '').split('\n')) {
    const item = /^ {2}- (.+)$/.exec(line);
    const entry = /^ {2}([A-Za-z][\w-]*): (.+)$/.exec(line);
    const top = /^([A-Za-z][\w-]*):(?: (.+))?$/.exec(line);
    if (item && open) {
      const list = (data[open] ??= []);
      if (!Array.isArray(list)) throw new Error(`mixed list and map: ${line}`);
      list.push(String(scalar(item[1] ?? '', line)));
    } else if (entry && open) {
      const map = (data[open] ??= {});
      if (typeof map !== 'object' || Array.isArray(map)) throw new Error(`mixed types: ${line}`);
      map[entry[1] ?? ''] = scalar(entry[2] ?? '', line);
    } else if (top) {
      const key = top[1] ?? '';
      if (key in data || key === open) throw new Error(`duplicate key: ${key}`);
      if (top[2] === undefined) {
        open = key;
      } else {
        open = undefined;
        data[key] = scalar(top[2], line);
      }
    } else {
      throw new Error(`unsupported frontmatter line: ${line}`);
    }
  }
  return { data, body: match[2] ?? '' };
}

export function listFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() || entry.isSymbolicLink())
    .map((entry) =>
      path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .sort();
}

export function listSkills(root: string): string[] {
  return readdirSync(path.join(root, '.claude', 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export function listAgents(root: string): string[] {
  return readdirSync(path.join(root, '.claude', 'agents'))
    .filter((name) => name.endsWith('.md'))
    .map((name) => name.slice(0, -'.md'.length))
    .sort();
}

export function readText(root: string, relative: string): string {
  return readFileSync(path.join(root, relative), 'utf8').replaceAll('\r\n', '\n');
}

export const readSkill = (root: string, name: string) =>
  parseFrontmatter(readText(root, `.claude/skills/${name}/SKILL.md`));

export const readAgent = (root: string, name: string) =>
  parseFrontmatter(readText(root, `.claude/agents/${name}.md`));

const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

function textProblems(root: string): string[] {
  const claude = path.join(root, '.claude');
  const problems: string[] = [];
  for (const folder of ['agents', 'skills']) {
    for (const file of listFiles(path.join(claude, folder))) {
      const relative = `.claude/${folder}/${file}`;
      const name = path.basename(file);
      if (!name.endsWith('.md') && name !== 'LICENSE') problems.push(`${relative}: not rules text`);
      const text = readFileSync(path.join(root, relative), 'utf8');
      if (hasHiddenCharacter(text)) problems.push(`${relative}: hidden character`);
      if (DYNAMIC_CONTEXT.test(text)) problems.push(`${relative}: dynamic context syntax`);
    }
  }
  return problems;
}

function provenanceRows(section: string): Map<string, string> {
  return new Map(
    [...section.matchAll(/^\| `([^`]+)`\s+\| `([0-9a-f]{64})`/gm)].map((row) => [
      row[1] ?? '',
      row[2] ?? '',
    ]),
  );
}

function thirdPartyProblems(root: string, name: string, provenance: string): string[] {
  const problems: string[] = [];
  const section = provenance
    .split(/^(?=##)/m)
    .find((part) => part.split('\n')[0] === `### ${name}`);
  if (!section) return [`${name}: no provenance entry`];
  for (const [label, pattern] of [
    ['source', /^- Source: <https:\/\/github\.com\//m],
    ['full commit', /^- Commit: `[0-9a-f]{40}`$/m],
    ['license', /^- License: \S/m],
    ['review date', /^- Reviewed: \d{4}-\d{2}-\d{2}$/m],
    ['local edits', /^- Local edits:$/m],
  ] as const) {
    if (!pattern.test(section)) problems.push(`${name}: provenance lacks ${label}`);
  }
  const folder = path.join(root, '.claude', 'skills', name);
  const rows = provenanceRows(section);
  const files = listFiles(folder).map((file) => `${name}/${file}`);
  for (const file of files) {
    const full = path.join(root, '.claude', 'skills', file);
    if (!rows.has(file)) problems.push(`${file}: not in provenance`);
    else if (rows.get(file) !== sha256(full)) problems.push(`${file}: differs from provenance`);
    if (FETCH_OR_INSTALL.test(readFileSync(full, 'utf8'))) {
      problems.push(`${file}: fetch or install command`);
    }
  }
  for (const file of rows.keys()) {
    if (!files.includes(file)) problems.push(`${file}: listed but missing`);
  }
  if (!existsSync(path.join(folder, 'LICENSE')) && !existsSync(path.join(folder, 'NOTICE.md'))) {
    problems.push(`${name}: no license text`);
  }
  const { data } = readSkill(root, name);
  if (data['disable-model-invocation'] !== true) problems.push(`${name}: not manual only`);
  for (const key of Object.keys(data)) {
    if (!THIRD_PARTY_KEYS.has(key)) problems.push(`${name}: frontmatter key ${key}`);
  }
  return problems;
}

/** Everything wrong with the agent and skill files of a repository root. */
export function skillProblems(root: string): string[] {
  const provenance = readText(root, PROVENANCE);
  const problems = textProblems(root);
  for (const name of listSkills(root)) {
    try {
      const { data } = readSkill(root, name);
      if (data.name !== name) problems.push(`${name}: name differs from its folder`);
      if (typeof data.description !== 'string' || data.description === '') {
        problems.push(`${name}: no description`);
      }
      for (const key of Object.keys(data)) {
        if (!SKILL_KEYS.has(key)) problems.push(`${name}: undocumented frontmatter key ${key}`);
      }
      if (!CASELENS_SKILLS.includes(name)) {
        problems.push(...thirdPartyProblems(root, name, provenance));
      }
    } catch (error) {
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const entry of provenance.matchAll(/^### (.+)$/gm)) {
    if (!listSkills(root).includes(entry[1] ?? '')) {
      problems.push(`${entry[1] ?? ''}: provenance without a skill`);
    }
  }
  return problems;
}
