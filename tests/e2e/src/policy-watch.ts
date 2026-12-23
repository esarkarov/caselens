import { test as base, expect, type BrowserContext } from '@playwright/test';

/** A `securitypolicyviolation` event, as the page saw it. */
export interface PolicyViolation {
  readonly page: string;
  readonly directive: string;
  readonly blocked: string;
  readonly sample: string;
  readonly source: string;
  readonly line: number;
  readonly disposition: string;
}

const BINDING = '__caselensPolicyViolation';

/**
 * Every test watches each page of its browser context for Content-Security-Policy violations,
 * report-only ones included, and fails when any was seen. A test that plants one on purpose takes
 * it out of `policyViolations` after checking it.
 */
export const test = base.extend<{ policyViolations: PolicyViolation[] }>({
  policyViolations: [
    async ({ context, browser }, use) => {
      const seen: PolicyViolation[] = [];
      const watch = async (watched: BrowserContext): Promise<void> => {
        await watched.exposeBinding(
          BINDING,
          ({ page }, violation: Omit<PolicyViolation, 'page'>) => {
            seen.push({ page: page.url(), ...violation });
          },
        );
        await watched.addInitScript((binding) => {
          document.addEventListener('securitypolicyviolation', (event) => {
            const report = (window as unknown as Record<string, (value: unknown) => Promise<void>>)[
              binding
            ];
            void report?.({
              directive: event.effectiveDirective,
              blocked: event.blockedURI,
              sample: event.sample,
              source: event.sourceFile,
              line: event.lineNumber,
              disposition: event.disposition,
            });
          });
        }, BINDING);
      };
      await watch(context);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const created = await newContext(options);
        await watch(created);
        return created;
      };
      try {
        await use(seen);
      } finally {
        browser.newContext = newContext;
      }
      expect(seen, 'Content-Security-Policy violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
