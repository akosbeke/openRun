import { expect, test as base } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';

// On a slow machine the first click or key would only end the loading screen
export const skipSplash = (context: BrowserContext) =>
  context.addInitScript(() => Object.assign(window, { plansaysSkipSplash: true }));

// For every spec but splash.spec.ts
export const test = base.extend({
  context: async ({ context }, use) => {
    await skipSplash(context);
    await use(context);
  },
});
export { expect };
