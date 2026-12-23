import { openExample, startPlan } from './helpers';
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
});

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
