import type { Page } from '@playwright/test';

/**
 * Text the page asks to draw with a face we do not ship: the mono files hold weights 400 and 500
 * only, and no file holds an italic. With `font-synthesis: none` the browser would draw such
 * text in another weight or upright instead of faking it, so each fault is text that changed.
 */
export async function fontFaults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.className = 'font-mono';
    document.body.append(probe);
    const monoFamily = getComputedStyle(probe).fontFamily.split(',')[0] ?? '';
    probe.remove();

    const root = getComputedStyle(document.documentElement);
    const faults: string[] = [];
    if (root.fontSynthesisWeight !== 'none')
      faults.push(`weight synthesis ${root.fontSynthesisWeight}`);
    if (root.fontSynthesisStyle !== 'none')
      faults.push(`style synthesis ${root.fontSynthesisStyle}`);

    for (const element of document.body.querySelectorAll('*')) {
      const ownText = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
      );
      if (!ownText) continue;
      const style = getComputedStyle(element);
      const where = `<${element.tagName.toLowerCase()}> "${element.textContent.trim().slice(0, 40)}"`;
      const weight = Number(style.fontWeight);
      if (style.fontFamily.split(',')[0] === monoFamily && weight !== 400 && weight !== 500) {
        faults.push(`mono at ${String(weight)}: ${where}`);
      }
      if (style.fontStyle !== 'normal') faults.push(`${style.fontStyle}: ${where}`);
    }
    return faults;
  });
}
