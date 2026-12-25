import { afterEach, describe, expect, it } from 'vitest';

import { PRODUCT_TITLE, documentTitle, showTitle } from './document-title';

afterEach(() => {
  document.head.innerHTML = '';
});

describe('the document title', () => {
  it('names the page, then the product', () => {
    expect(documentTitle('HG-1001')).toBe('HG-1001 · CaseLens');
    expect(PRODUCT_TITLE).toBe('CaseLens');
  });

  it('changes the text of the title element the framework rendered, and gives it back', () => {
    document.head.innerHTML = '<title>Case · CaseLens</title>';
    const element = document.querySelector('title');
    const text = element?.firstChild;

    const restore = showTitle('HG-1001');

    expect(document.title).toBe('HG-1001 · CaseLens');
    expect(document.querySelector('title')).toBe(element);
    expect(element?.firstChild).toBe(text);
    restore();
    expect(document.title).toBe('Case · CaseLens');
    expect(element?.firstChild).toBe(text);
  });

  it('sets the title when the page has no title element yet', () => {
    const restore = showTitle('HG-1001');

    expect(document.title).toBe('HG-1001 · CaseLens');
    restore();
  });
});
