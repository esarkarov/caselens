import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import HomePage from './page';

describe('HomePage', () => {
  it('identifies the product and its operating principle', () => {
    render(<HomePage />);

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'An agent investigates the case. A person decides it.',
    );
    const principle = screen.getByRole('region', { name: 'Who does what' });
    expect(
      within(principle)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['The agent proposes.', 'A human approves.', 'The server executes.']);
  });

  it('has one main heading and skips no level', () => {
    render(<HomePage />);

    const levels = screen.getAllByRole('heading').map((heading) => Number(heading.tagName[1]));
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    levels.slice(1).forEach((level, at) => {
      expect(level - (levels[at] ?? 0)).toBeLessThanOrEqual(1);
    });
  });

  it('leads to the case list, to sign-in and to its own sections, and nowhere else', () => {
    const { container } = render(<HomePage />);

    const links = screen
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      ['How it works', '#how-it-works'],
      ['Who does what', '#who-does-what'],
      ['Sign in', '/sign-in'],
      ['Open the case list', '/cases'],
      ['See how it works', '#how-it-works'],
      ['Open the case list', '/cases'],
      ['How it works', '#how-it-works'],
      ['Who does what', '#who-does-what'],
      ['Sign in', '/sign-in'],
    ]);
    for (const [, href] of links) {
      if (href?.startsWith('#') === true) {
        expect(container.querySelector(href), href).toBeInTheDocument();
      }
    }
  });

  it('says that actions are simulated', () => {
    render(<HomePage />);

    expect(
      screen.getByText(
        'In this version, actions are simulated: no money is paid out and no message is sent.',
      ),
    ).toBeInTheDocument();
  });

  it('no longer shows the Phase 1 package wiring footer (D-21)', () => {
    render(<HomePage />);

    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      'CaseLens, a case workspace for support teams.',
    );
    expect(screen.queryByText(/@caselens\//)).not.toBeInTheDocument();
  });
});
