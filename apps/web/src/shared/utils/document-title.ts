export const PRODUCT_TITLE = 'CaseLens';

/** A title stays in the browser's history: give it a reference, never a customer's text. */
export const documentTitle = (name: string): string => `${name} · ${PRODUCT_TITLE}`;

/**
 * Shows a title chosen after the page loaded, and returns what gives the earlier one back. It
 * changes the text node of the existing title element, so the framework, which rendered that node,
 * can still replace it on the next navigation.
 */
export function showTitle(name: string): () => void {
  const text = document.querySelector('title')?.firstChild;
  if (!(text instanceof Text)) {
    const earlier = document.title;
    document.title = documentTitle(name);
    return () => {
      document.title = earlier;
    };
  }
  const earlier = text.data;
  text.data = documentTitle(name);
  return () => {
    text.data = earlier;
  };
}
