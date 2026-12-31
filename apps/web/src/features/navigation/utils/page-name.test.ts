import { describe, expect, it } from 'vitest';

import { isCurrent, pageName } from './page-name';

describe('the current link', () => {
  it.each([
    ['/cases', '/cases'],
    ['/cases/case_1', '/cases'],
    ['/cases/case_1/log', '/cases'],
    ['/approvals', '/approvals'],
    ['/audit', '/audit'],
  ])('marks %s as within %s', (pathname, href) => {
    expect(isCurrent(pathname, href)).toBe(true);
  });

  it.each([
    ['/casesx', '/cases'],
    ['/', '/cases'],
    ['/approvals', '/cases'],
    ['/audit-log', '/audit'],
  ])('does not mark %s as within %s', (pathname, href) => {
    expect(isCurrent(pathname, href)).toBe(false);
  });
});

describe('the page name in the top bar', () => {
  it.each([
    ['/cases', 'Cases'],
    ['/approvals', 'Approvals'],
    ['/policies', 'Policies'],
    ['/audit', 'Audit log'],
    ['/usage', 'Usage'],
    ['/settings', 'Settings'],
    ['/cases/case_1', 'Case'],
    ['/cases/case_1/log', 'Log and replay'],
    ['/elsewhere', 'CaseLens'],
  ])('names %s "%s"', (pathname, name) => {
    expect(pageName(pathname)).toBe(name);
  });
});
