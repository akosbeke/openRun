import { readFile } from 'node:fs/promises';
import { headersFile } from '../scripts/demoHosting';
import { note, openExample, startPlan } from './helpers';
import { expect, test } from './test';

test('the site sends its policy with every file, and long caching only with the assets', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const script = await page.locator('script[src^="/assets/"]').getAttribute('src');
  for (const path of ['/', script ?? '']) {
    const headers = (await request.get(path)).headers();
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['cache-control']?.includes('immutable')).toBe(path === script);
  }
  // The host reads them from this file
  const file = new URL('../dist-demo/_headers', import.meta.url);
  expect(await readFile(file, 'utf8')).toBe(headersFile());
});

for (const [colorScheme, background] of [
  ['light', 'rgb(243, 243, 241)'],
  ['dark', 'rgb(14, 14, 16)'],
] as const) {
  test(`the page for a missing address leads to the demo, in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/404.html');
    await expect(page.getByText("This page doesn't exist.")).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('background-color', background);
    await page.getByRole('link', { name: 'Open the demo' }).click();
    await expect(note(page)).toBeVisible();
  });
}

test.describe('the policy', () => {
  test.use({ allowedErrors: /violates .* Content Security Policy/ });

  test('stops a request to another host', async ({ page }) => {
    await openExample(page);
    const blocked = page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          document.addEventListener('securitypolicyviolation', (e) => resolve(e.blockedURI));
          fetch('https://example.com/').catch(() => {});
        }),
    );
    expect(await blocked).toContain('https://example.com');
  });
});

test.describe('without the example', () => {
  test.use({ splash: true });

  // The loading screen says so when the app can't start
  const failed = "openRun couldn't start.";

  test.describe('as its code does not load', () => {
    test.use({ allowedErrors: /ERR_FAILED|Could not load the demo/ });

    test('the app opens empty', async ({ page }) => {
      let isBlocked = false;
      await page.route('**/assets/launch-*.js', (route) => {
        isBlocked = true;
        return route.abort();
      });
      await page.goto('/');
      await expect(startPlan(page)).toBeVisible();
      await expect(page.getByText(failed)).toHaveCount(0);
      expect(isBlocked).toBe(true);
    });
  });

  test.describe('as the browser refuses to store', () => {
    test.use({ allowedErrors: /Could not/ });

    test('the app opens empty', async ({ page }) => {
      await page.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('denied', 'QuotaExceededError');
        };
      });
      await page.goto('/');
      await expect(startPlan(page)).toBeVisible();
      await expect(page.getByText(failed)).toHaveCount(0);
      expect(await page.evaluate(() => localStorage.length)).toBe(0);
    });
  });
});
