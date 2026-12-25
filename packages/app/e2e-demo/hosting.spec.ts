import { readFile, readdir } from 'node:fs/promises';
import { runPanel } from '../e2e/helpers';
import { headersFile } from '../scripts/demoHosting';
import { note, openExample, startPlan } from './helpers';
import { expect, test } from './test';

const dist = new URL('../dist-demo/', import.meta.url);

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
  expect(await readFile(new URL('_headers', dist), 'utf8')).toBe(headersFile());
});

test('the site has neither the developer view nor its example plans', async ({ page }) => {
  // Its address opens Today, as an unknown one does
  for (const path of ['/#/unknown', '/#/settings/developer']) {
    await page.goto('about:blank');
    await page.goto(path);
    await expect(runPanel(page)).toBeVisible();
  }

  const fixture = new URL('../../engine/fixtures/firstMarathonInjury.json', import.meta.url);
  // Words that only this example plan has
  const { injuryNotes } = JSON.parse(await readFile(fixture, 'utf8')).runner;
  expect(injuryNotes).toMatch(/\w/);
  const assets = new URL('assets/', dist);
  const scripts = (await readdir(assets)).filter((name) => name.endsWith('.js'));
  expect(scripts).not.toEqual([]);
  for (const name of scripts) {
    const code = await readFile(new URL(name, assets), 'utf8');
    for (const words of [injuryNotes, 'Test the plan engine'])
      expect(code.includes(words), `${name} has "${words}"`).toBe(false);
  }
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
  const failed = "Plan Says Run couldn't start.";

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
