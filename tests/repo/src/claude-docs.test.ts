import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { CASELENS_SKILLS, listAgents, listFiles, listSkills, readText } from './claude-files';
import { REPO_ROOT } from './fixture-repo';

const GUIDES = 'docs/claude-code';
// Dated or generated records name paths that were never meant to stay.
const HISTORY = new Set([`${GUIDES}/documentation-audit.md`, `${GUIDES}/third-party-skills.md`]);
const OPTIONAL_PATHS = new Set(['.claude/settings.local.json']);
const REPOSITORY_PATH =
  /^(\.claude|\.github|\.husky|apps|docs|packages|scripts|tests)\/[^\s*{}<>$…]*$/;

const markdownIn = (root: string, folder: string) =>
  listFiles(path.join(root, folder))
    .filter((file) => file.endsWith('.md'))
    .map((file) => `${folder}/${file}`);

function environmentFiles(root: string): string[] {
  return [
    'CLAUDE.md',
    'apps/api/CLAUDE.md',
    'apps/web/CLAUDE.md',
    ...markdownIn(root, GUIDES),
    ...markdownIn(root, '.claude/agents'),
    ...markdownIn(root, '.claude/skills'),
  ];
}

const isCurrent = (file: string) =>
  !HISTORY.has(file) &&
  (!file.startsWith('.claude/skills/') || CASELENS_SKILLS.includes(file.split('/')[2] ?? ''));

const withoutFences = (text: string) => text.replace(/^```[\s\S]*?^```/gm, '');

function anchorsOf(text: string): Set<string> {
  return new Set(
    [...withoutFences(text).matchAll(/^#{1,6} (.+)$/gm)].map((heading) =>
      (heading[1] ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, '')
        .replaceAll(' ', '-'),
    ),
  );
}

function linkProblems(root: string, file: string): string[] {
  const prose = withoutFences(readText(root, file)).replace(/`[^`\n]*`/g, '');
  return [...prose.matchAll(/\]\(([^)\s]+)\)/g)].flatMap((link) => {
    const [target = '', anchor] = (link[1] ?? '').split('#');
    if (/^[a-z]+:/i.test(target)) return [];
    const resolved =
      target === '' ? file : path.posix.join(path.posix.dirname(file), decodeURIComponent(target));
    if (!existsSync(path.join(root, resolved))) return [`${file}: broken link ${target}`];
    if (anchor === undefined || !resolved.endsWith('.md')) return [];
    return anchorsOf(readText(root, resolved)).has(anchor)
      ? []
      : [`${file}: missing anchor ${resolved}#${anchor}`];
  });
}

function pathProblems(root: string, file: string): string[] {
  return [...withoutFences(readText(root, file)).matchAll(/`([^`\n]+)`/g)]
    .map((span) => span[1] ?? '')
    .filter((span) => REPOSITORY_PATH.test(span) && !OPTIONAL_PATHS.has(span))
    .filter((span) => !existsSync(path.join(root, span)))
    .map((span) => `${file}: no such path ${span}`);
}

function catalogProblems(root: string): string[] {
  const catalogs = [
    {
      file: `${GUIDES}/agent-catalog.md`,
      names: listAgents(root),
      sources: (name: string) => [`.claude/agents/${name}.md)`],
    },
    {
      file: `${GUIDES}/skill-catalog.md`,
      names: listSkills(root),
      sources: (name: string) => [
        `.claude/skills/${name}/SKILL.md)`,
        `third-party-skills.md#${name})`,
      ],
    },
  ];
  return catalogs.flatMap(({ file, names, sources }) => {
    const rows = [...readText(root, file).matchAll(/^\| `([a-z0-9-]+)`\s+\|.*$/gm)];
    const listed = rows.map((row) => row[1] ?? '');
    return [
      ...names.filter((name) => !listed.includes(name)).map((name) => `${file}: lacks ${name}`),
      ...listed.filter((name) => !names.includes(name)).map((name) => `${file}: stale ${name}`),
      ...listed
        .filter((name, index) => listed.indexOf(name) !== index)
        .map((name) => `${file}: lists ${name} twice`),
      ...rows
        .filter((row) => !sources(row[1] ?? '').some((source) => row[0].includes(source)))
        .map((row) => `${file}: wrong source for ${row[1] ?? ''}`),
    ];
  });
}

describe('Claude Code environment documents', () => {
  const files = environmentFiles(REPO_ROOT);

  it('has no broken relative link or anchor', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files.flatMap((file) => linkProblems(REPO_ROOT, file))).toEqual([]);
  });

  it('names only repository paths that exist', () => {
    expect(files.filter(isCurrent).flatMap((file) => pathProblems(REPO_ROOT, file))).toEqual([]);
  });

  it('keeps both catalogs in step with the agents and skills on disk', () => {
    expect(catalogProblems(REPO_ROOT)).toEqual([]);
  });

  it('keeps the root CLAUDE.md small enough to load in every session', () => {
    const text = readText(REPO_ROOT, 'CLAUDE.md');

    expect(text.split('\n').length).toBeLessThanOrEqual(140);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(10_240);
  });
});

describe('the document checks catch planted defects', () => {
  const temporary: string[] = [];
  afterAll(() => {
    for (const directory of temporary) rmSync(directory, { recursive: true, force: true });
  });

  function copy(): string {
    const root = mkdtempSync(path.join(tmpdir(), 'caselens docs (copy) '));
    temporary.push(root);
    for (const folder of ['.claude/agents', '.claude/skills', GUIDES]) {
      cpSync(path.join(REPO_ROOT, folder), path.join(root, folder), { recursive: true });
    }
    return root;
  }

  const put = (root: string, relative: string, content: string) => {
    mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    writeFileSync(path.join(root, relative), content);
  };

  it.each([
    ['a missing file', '[gone](missing.md)', 'broken link missing.md'],
    ['a missing anchor', '[part](#not-here)', 'missing anchor'],
    ['a missing anchor elsewhere', '[part](other.md#not-here)', 'missing anchor docs/other.md'],
  ])('reports %s', (_label, line, problem) => {
    const root = copy();
    put(root, 'docs/other.md', '# Here\n');
    put(root, 'docs/page.md', `# Page\n\n${line}\n`);

    expect(linkProblems(root, 'docs/page.md').join()).toContain(problem);
  });

  it('accepts a working anchor and ignores code', () => {
    const root = copy();
    put(root, 'docs/other.md', '## Amendment (2026-12-03): folder depth\n');
    put(
      root,
      'docs/page.md',
      '[ok](other.md#amendment-2026-12-03-folder-depth) `[x](nope.md)`\n\n```\n[y](nope.md)\n```\n',
    );

    expect(linkProblems(root, 'docs/page.md')).toEqual([]);
  });

  it('reports a path that no longer exists', () => {
    const root = copy();
    put(root, 'docs/page.md', 'See `apps/api/src/gone.ts` and `packages/*` and `src/any.ts`.\n');

    expect(pathProblems(root, 'docs/page.md')).toEqual([
      'docs/page.md: no such path apps/api/src/gone.ts',
    ]);
  });

  it('reports an agent added without a catalog row', () => {
    const root = copy();
    put(root, '.claude/agents/extra-agent.md', '---\nname: extra-agent\n---\n');

    expect(catalogProblems(root)).toEqual([`${GUIDES}/agent-catalog.md: lacks extra-agent`]);
  });

  it('reports a skill added without a catalog row', () => {
    const root = copy();
    put(root, '.claude/skills/extra-skill/SKILL.md', '---\nname: extra-skill\n---\n');

    expect(catalogProblems(root)).toEqual([`${GUIDES}/skill-catalog.md: lacks extra-skill`]);
  });

  it.each([
    ['agent', '.claude/agents/testing-engineer.md', 'agent-catalog.md: stale testing-engineer'],
    ['skill', '.claude/skills/refactoring', 'skill-catalog.md: stale refactoring'],
  ])('reports an %s removed while its row stays', (_label, relative, problem) => {
    const root = copy();
    rmSync(path.join(root, relative), { recursive: true });

    expect(catalogProblems(root)).toEqual([`${GUIDES}/${problem}`]);
  });
});
