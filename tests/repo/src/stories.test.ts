import { readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

const WEB_SRC = path.join(REPO_ROOT, 'apps/web/src');
const SHARED_UI = path.join(WEB_SRC, 'shared/ui');
const CATALOG_STORIES = path.join(REPO_ROOT, 'apps/web/.storybook/stories/catalog');
/** One snapshot for each component of the catalog, which `packages/catalog` proves complete. */
const CATALOG_SNAPSHOTS = path.join(REPO_ROOT, 'packages/catalog/src/__snapshots__/components');

const STORY = '.stories.tsx';

/** A shared component without a story, and why. */
const WITHOUT_STORY: Readonly<Record<string, string>> = {
  'theme-provider': 'It draws nothing: it hands the chosen theme to the page.',
};

const namesOf = (files: readonly string[], ending: RegExp) =>
  files.filter((file) => ending.test(file)).map((file) => file.replace(ending, ''));

function withoutStory(components: readonly string[], files: readonly string[]): string[] {
  return components.filter((component) => !files.includes(`${component}${STORY}`));
}

/** @param file POSIX path under src/ */
const standsBesideAComponent = (file: string) =>
  /^shared\/ui\/[^/]+$/.test(file) || /^(?:features|entities)\/[^/]+\/components\//.test(file);

describe('the stories', () => {
  it('show every shared component', () => {
    const files = readdirSync(SHARED_UI);
    const components = namesOf(files, /(?<!\.(?:test|stories))\.tsx$/).filter(
      (component) => !Object.hasOwn(WITHOUT_STORY, component),
    );
    expect(components).toContain('button');
    expect(withoutStory(components, files)).toEqual([]);
  });

  it('show every catalog component', () => {
    const components = namesOf(readdirSync(CATALOG_SNAPSHOTS), /\.v\d+\.json$/);
    expect(components).toContain('approval-card');
    expect(withoutStory(components, readdirSync(CATALOG_STORIES))).toEqual([]);
  });

  it('leave out only components that exist and have none', () => {
    const files = readdirSync(SHARED_UI);
    for (const component of Object.keys(WITHOUT_STORY)) {
      expect(files).toContain(`${component}.tsx`);
      expect(files).not.toContain(`${component}${STORY}`);
    }
  });

  it('stand beside a component, in shared/ui or in components/ of a slice', () => {
    const stories = readdirSync(WEB_SRC, { recursive: true, encoding: 'utf8' })
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => /\.stories\.\w+$/.test(file));
    expect(stories.length).toBeGreaterThan(0);
    expect(stories.filter((file) => !standsBesideAComponent(file))).toEqual([]);
    expect(stories.filter((file) => !file.endsWith(STORY))).toEqual([]);
  });

  it('notice a component without a story and a story in the wrong place', () => {
    expect(withoutStory(['button', 'badge'], ['button.stories.tsx'])).toEqual(['badge']);
    for (const file of [
      'features/usage/usage.stories.tsx',
      'features/usage/hooks/usage.stories.tsx',
      'shared/utils/money.stories.tsx',
      'app/page.stories.tsx',
    ]) {
      expect(standsBesideAComponent(file), file).toBe(false);
    }
  });
});
