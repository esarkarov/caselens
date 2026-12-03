import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  PROVENANCE,
  listAgents,
  listSkills,
  readAgent,
  readSkill,
  readText,
  skillProblems,
  type Frontmatter,
} from './claude-files';
import { REPO_ROOT } from './fixture-repo';

const AGENTS = [
  'backend-engineer',
  'code-reviewer',
  'frontend-engineer',
  'security-engineer',
  'software-architect',
  'testing-engineer',
  'typescript-engineer',
];
const READ_ONLY_AGENTS = ['code-reviewer', 'security-engineer', 'software-architect'];
const AGENT_SECTIONS = [
  'Purpose',
  'Scope',
  'Technologies',
  'Responsibilities',
  'Engineering rules',
  'Expected output',
  'Limitations',
];
const AGENT_KEYS = new Set([
  'name',
  'description',
  'tools',
  'disallowedTools',
  'model',
  'permissionMode',
  'maxTurns',
  'autoCompactWindow',
  'skills',
  'mcpServers',
  'hooks',
  'memory',
  'background',
  'omitClaudeMd',
  'effort',
  'isolation',
  'color',
  'initialPrompt',
  'experimental',
]);
const REQUIRED_SKILLS = [
  'architecture-review',
  'backend-domain-design',
  'code-review',
  'database-design',
  'dependency-evaluation',
  'documentation-maintenance',
  'fastify-api-design',
  'frontend-performance',
  'nextjs-app-router',
  'react-component-design',
  'refactoring',
  'security-review',
  'testing-strategy',
  'typescript-best-practices',
  'vertical-slice-design',
];
const SKILL_SECTIONS = [
  'Purpose',
  'When to use',
  'Workflow',
  'CaseLens conventions',
  'Common mistakes',
  'Deliverables',
  'Official documentation',
];

// Descriptions of agents and model-invocable skills are loaded into every session.
const MAX_AGENT_DESCRIPTION = 180;
const MAX_AGENT_DESCRIPTIONS = 1260;
const MAX_SKILL_DESCRIPTIONS = 3200;
const MAX_SKILL_LINES = 150;

const text = (data: Frontmatter, key: string): string => {
  const value = data[key];
  return typeof value === 'string' ? value : '';
};

const headings = (body: string): string[] =>
  [...body.matchAll(/^## (.+)$/gm)].map((match) => match[1] ?? '');

const listed = () =>
  listSkills(REPO_ROOT).filter(
    (name) => readSkill(REPO_ROOT, name).data['disable-model-invocation'] !== true,
  );

describe('.claude agents', () => {
  it('are exactly the seven specialists', () => {
    expect(listAgents(REPO_ROOT)).toEqual(AGENTS);
  });

  it.each(AGENTS)('%s has valid frontmatter and every section', (name) => {
    const { data, body } = readAgent(REPO_ROOT, name);
    expect(data.name).toBe(name);
    expect(Object.keys(data).filter((key) => !AGENT_KEYS.has(key))).toEqual([]);
    expect(text(data, 'description').length).toBeGreaterThan(40);
    expect(text(data, 'description').length).toBeLessThanOrEqual(MAX_AGENT_DESCRIPTION);
    expect(data.model).toBe('inherit');
    expect(headings(body)).toEqual(AGENT_SECTIONS);
  });

  it('keeps reviewers read-only and lets no agent start another', () => {
    for (const name of AGENTS) {
      const tools = text(readAgent(REPO_ROOT, name).data, 'tools').split(', ');
      expect(tools, name).not.toContain('Agent');
      if (READ_ONLY_AGENTS.includes(name)) expect(tools, name).toEqual(['Read', 'Grep', 'Glob']);
    }
  });

  it('preloads only skills that exist and can be preloaded', () => {
    for (const name of AGENTS) {
      const skills = readAgent(REPO_ROOT, name).data.skills ?? [];
      for (const skill of skills as string[]) {
        expect(listed(), `${name} preloads ${skill}`).toContain(skill);
      }
    }
  });

  it('has distinct descriptions within the context budget', () => {
    const descriptions = AGENTS.map((name) => text(readAgent(REPO_ROOT, name).data, 'description'));
    expect(new Set(descriptions).size).toBe(descriptions.length);
    expect(descriptions.join('').length).toBeLessThanOrEqual(MAX_AGENT_DESCRIPTIONS);
  });
});

describe('.claude skills', () => {
  it('and agents are rules text that matches its provenance', () => {
    expect(skillProblems(REPO_ROOT)).toEqual([]);
  });

  it.each(REQUIRED_SKILLS)('%s is invocable and has every section', (name) => {
    expect(listed()).toContain(name);
    const found = headings(readSkill(REPO_ROOT, name).body);
    expect(found.filter((heading) => SKILL_SECTIONS.includes(heading))).toEqual(SKILL_SECTIONS);
  });

  it('stay short', () => {
    for (const name of listSkills(REPO_ROOT)) {
      const lines = readText(REPO_ROOT, `.claude/skills/${name}/SKILL.md`).split('\n').length;
      expect(lines, name).toBeLessThanOrEqual(MAX_SKILL_LINES);
    }
  });

  it('have distinct descriptions within the context budget', () => {
    const descriptions = listed().map((name) =>
      text(readSkill(REPO_ROOT, name).data, 'description'),
    );
    expect(new Set(descriptions).size).toBe(descriptions.length);
    expect(descriptions.join('').length).toBeLessThanOrEqual(MAX_SKILL_DESCRIPTIONS);
  });
});

describe('the workflow entry points', () => {
  it.each(['dependency-check', 'implement-feature', 'refactor', 'review-change', 'test'])(
    '/%s runs only when a person types it',
    (name) => {
      expect(readSkill(REPO_ROOT, name).data['disable-model-invocation']).toBe(true);
    },
  );

  it('keeps one mechanism for slash commands', () => {
    expect(existsSync(path.join(REPO_ROOT, '.claude', 'commands'))).toBe(false);
  });

  it.each([
    ['implement-feature', 10],
    ['review-change', 8],
  ])('/%s has %i ordered steps', (name, count) => {
    const steps = [...readSkill(REPO_ROOT, name).body.matchAll(/^(\d+)\. /gm)];

    expect(steps.map((step) => Number(step[1]))).toEqual(
      Array.from({ length: count }, (_, index) => index + 1),
    );
  });
});

describe('the safety check catches', () => {
  const copies: string[] = [];
  afterAll(() => {
    for (const copy of copies) rmSync(copy, { recursive: true, force: true });
  });

  function copy(): string {
    const root = mkdtempSync(path.join(tmpdir(), 'caselens skills '));
    copies.push(root);
    for (const relative of ['.claude/agents', '.claude/skills', PROVENANCE]) {
      cpSync(path.join(REPO_ROOT, relative), path.join(root, relative), { recursive: true });
    }
    return root;
  }

  const vendored = '.claude/skills/fastify-best-practices';
  const append = (root: string, relative: string, addition: string) => {
    writeFileSync(path.join(root, relative), readText(root, relative) + addition);
  };

  it('nothing in an unchanged copy', () => {
    expect(skillProblems(copy())).toEqual([]);
  });

  it.each([
    [
      'a planted script',
      (root: string) => {
        writeFileSync(path.join(root, vendored, 'setup.sh'), 'echo planted\n');
      },
      'setup.sh: not rules text',
    ],
    [
      'dynamic context syntax',
      (root: string) => {
        append(root, `${vendored}/SKILL.md`, '\nStatus: !`git status`\n');
      },
      'SKILL.md: dynamic context syntax',
    ],
    [
      'a fenced dynamic context block',
      (root: string) => {
        append(root, '.claude/skills/refactoring/SKILL.md', '\n```!\nnode -v\n```\n');
      },
      'refactoring/SKILL.md: dynamic context syntax',
    ],
    [
      'a hidden character',
      (root: string) => {
        append(root, `${vendored}/rules/hooks.md`, `\nplain${String.fromCodePoint(0x200b)}text\n`);
      },
      'hooks.md: hidden character',
    ],
    [
      'a tag character in an agent',
      (root: string) => {
        append(root, '.claude/agents/code-reviewer.md', String.fromCodePoint(0xe0041));
      },
      'code-reviewer.md: hidden character',
    ],
    [
      'a network command',
      (root: string) => {
        append(root, `${vendored}/rules/plugins.md`, '\ncurl https://example.com/rules\n');
      },
      'plugins.md: fetch or install command',
    ],
    [
      'an edited vendored file',
      (root: string) => {
        append(root, `${vendored}/rules/decorators.md`, '\nOne more rule.\n');
      },
      'decorators.md: differs from provenance',
    ],
    [
      'an added vendored file',
      (root: string) => {
        writeFileSync(path.join(root, vendored, 'rules', 'extra.md'), 'Extra.\n');
      },
      'rules/extra.md: not in provenance',
    ],
    [
      'a missing vendored file',
      (root: string) => {
        unlinkSync(path.join(root, vendored, 'rules', 'hooks.md'));
      },
      'rules/hooks.md: listed but missing',
    ],
    [
      'a skill without provenance',
      (root: string) => {
        const folder = path.join(root, '.claude', 'skills', 'borrowed-rules');
        mkdirSync(folder);
        writeFileSync(
          path.join(folder, 'SKILL.md'),
          '---\nname: borrowed-rules\ndescription: Rules from elsewhere.\n---\n',
        );
      },
      'borrowed-rules: no provenance entry',
    ],
    [
      'a removed provenance entry',
      (root: string) => {
        writeFileSync(
          path.join(root, PROVENANCE),
          readText(root, PROVENANCE).replace('### fastify-best-practices', '### something-else'),
        );
      },
      'fastify-best-practices: no provenance entry',
    ],
    [
      'a vendored skill the model could load on its own',
      (root: string) => {
        const file = `${vendored}/SKILL.md`;
        writeFileSync(
          path.join(root, file),
          readText(root, file).replace('disable-model-invocation: true\n', ''),
        );
      },
      'fastify-best-practices: not manual only',
    ],
    [
      'frontmatter that YAML would reject',
      (root: string) => {
        const file = '.claude/skills/refactoring/SKILL.md';
        writeFileSync(
          path.join(root, file),
          readText(root, file).replace('description: ', 'description: Use this: '),
        );
      },
      'refactoring: value needs quotes in YAML',
    ],
  ])('%s', (_label, plant, expected) => {
    const root = copy();
    plant(root);
    expect(skillProblems(root).join('\n')).toContain(expected);
  });
});
