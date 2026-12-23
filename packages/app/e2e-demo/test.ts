import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import { skipSplash } from '../e2e/test';

export const TODAY = '2026-12-23';
export const TOMORROW = '2026-12-24';

type Options = {
  // The errors in the console that a test sets off itself
  allowedErrors: RegExp | undefined;
  splash: boolean;
};

export const test = base.extend<Options & { quiet: undefined }>({
  allowedErrors: [undefined, { option: true }],
  splash: [false, { option: true }],
  context: async ({ context, splash }, use) => {
    if (!splash) await skipSplash(context);
    await use(context);
  },
  page: async ({ page }, use) => {
    await setDay(page, TODAY);
    await use(page);
  },
  // Every request stays on the site, and the console has no error; a breach of the policy is one
  quiet: [
    async ({ context, baseURL, allowedErrors }, use) => {
      const problems: string[] = [];
      const origins = new Set<string>();
      context.on('request', (request) => {
        const { origin, protocol } = new URL(request.url());
        if (protocol === 'blob:' || protocol === 'data:') return;
        origins.add(origin);
      });
      context.on('console', (message) => {
        const text = message.text();
        if (message.type() === 'error' && !allowedErrors?.test(text)) problems.push(text);
      });
      context.on('weberror', (error) => problems.push(String(error.error())));
      await use(undefined);
      expect(problems).toEqual([]);
      expect([...origins]).toEqual([baseURL]);
    },
    { auto: true },
  ],
});
export { expect };

// 10:00 on the day; timers run on
export const setDay = (page: Page, day: string) =>
  page.clock.setFixedTime(new Date(`${day}T10:00:00+01:00`));
