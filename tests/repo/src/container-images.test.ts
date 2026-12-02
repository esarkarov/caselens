import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

const COMPOSE_FILE = 'docker-compose.yml';
const CI_FILE = '.github/workflows/ci.yml';

/** `name:tag@sha256:<64 hex>`: the tag stays for readability, the digest is what is pulled. */
const PINNED_IMAGE = /^[a-z0-9][a-z0-9./_-]*:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}$/;

function imagesIn(relative: string): string[] {
  const text = readFileSync(path.join(REPO_ROOT, relative), 'utf8');
  return [...text.matchAll(/^[ \t]*image:[ \t]*(\S+)[ \t]*(?:#.*)?$/gm)].map(
    (match) => match[1] ?? '',
  );
}

describe('container images (docs/ci-cd.md, "Container image pinning")', () => {
  it('pins every image by digest, in docker-compose.yml and in the CI service container', () => {
    for (const file of [COMPOSE_FILE, CI_FILE]) {
      const images = imagesIn(file);
      expect(images.length, `${file} should declare an image`).toBeGreaterThan(0);
      for (const image of images) {
        expect(image, `${file}: ${image}`).toMatch(PINNED_IMAGE);
      }
    }
  });

  it('uses the PostgreSQL reference of docker-compose.yml for every service in ci.yml', () => {
    // Dependabot's docker-compose ecosystem updates the compose file only. It does not read
    // `services.<id>.image` in workflows, so this test is what flags drift in ci.yml.
    const [compose, ...others] = imagesIn(COMPOSE_FILE);
    expect(others).toEqual([]);
    const services = imagesIn(CI_FILE);
    // Verify and the end-to-end job each run their own database.
    expect(services).toHaveLength(2);
    expect(services).toEqual(services.map(() => compose));
  });

  it('keeps PostgreSQL on the 18 line (ADR 0004 holds it until 19.1)', () => {
    expect(imagesIn(COMPOSE_FILE)).toEqual([expect.stringMatching(/^postgres:18-alpine@sha256:/)]);
  });
});
