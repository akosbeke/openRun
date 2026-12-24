import type { Page } from '@playwright/test';
import {
  chooseUnit,
  createRacePlan,
  expectNoSidewaysScroll,
  expectStill,
  scrollY,
} from './helpers';
import { expect, test } from './test';

// The title, value and control of a row stand beside each other, inside the panel's padding
async function expectRowsFit(page: Page) {
  const rows = await page.locator('.settings .row').evaluateAll((all) =>
    all.map((row) => {
      const box = (el: Element) => {
        // With its text, which can be wider than its box
        const range = document.createRange();
        range.selectNode(el);
        const { left, right } = range.getBoundingClientRect();
        return { left, right };
      };
      const title = row.querySelector('.row-title');
      if (!title) throw new Error('A row has no title');
      return {
        name: row.textContent,
        row: box(row),
        parts: [
          title,
          ...row.querySelectorAll('.row-value, .segments, .row-chevron, .row-share'),
        ].map(box),
      };
    }),
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const { name, row, parts } of rows) {
    expect(parts.at(-1)?.right, name ?? '').toBeLessThanOrEqual(row.right);
    parts.slice(1).forEach((part, i) => {
      expect(parts[i]?.right, name ?? '').toBeLessThanOrEqual(part.left);
    });
  }
}

test.describe('settings', () => {
  test('opens Settings from Today and goes back', async ({ page }) => {
    await createRacePlan(page);

    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/#\/settings/);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    await page.getByRole('link', { name: 'Back to Today' }).click();
    await expect(page).toHaveURL(/#\/today/);
  });

  test('Dark theme stays after a reload', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');

    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(14, 14, 16)');
    await expect(
      page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('a chosen language is there at once and after a reload', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    await page.getByRole('button', { name: /^Language English/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Magyar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Beállítások' })).toBeAttached();
    await page.getByRole('button', { name: 'Kész' }).click();
    await page.setViewportSize({ width: 360, height: 740 });
    await expectRowsFit(page);
    await expectNoSidewaysScroll(page);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hu');
    await page.getByRole('button', { name: 'Nyelv Magyar' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Mint a böngészőben/ })
      .click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('heart rate zones opens Zones and returns to Settings', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');

    await page.getByRole('link', { name: /Heart rate zones/ }).click();
    await expect(page).toHaveURL(/#\/zones/);

    await page.getByRole('link', { name: 'Back to Settings' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  test('no Watch or Health rows in the browser', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');

    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByText('Watch and Health')).toHaveCount(0);
    await expect(page.getByText('Apple Health')).toHaveCount(0);
    await expect(page.getByRole('switch')).toHaveCount(0);
  });

  test('a note about your data comes on screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await createRacePlan(page);
    await page.goto('/#/settings/data');
    await page
      .getByLabel('Restore from a file')
      .and(page.locator('input'))
      .setInputFiles({
        name: 'other.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{}'),
      });
    await expect(page.getByText("This isn't a Plan Says Run export.")).toBeInViewport({ ratio: 1 });
  });

  test('Settings fits at 375 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await createRacePlan(page);
    await page.goto('/#/settings');
    const fits = async () => {
      await expectNoSidewaysScroll(page);
      await expectRowsFit(page);
    };
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await fits();

    await chooseUnit(page, 'miles');
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByRole('button', { name: /^Your plan is still in km/ })).toBeVisible();
    await fits();
  });

  test('Your data fits at 375 px while an export is prepared', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await createRacePlan(page);
    await page.goto('/#/settings/data');
    await expect(page.getByRole('heading', { level: 1, name: 'Your data' })).toBeVisible();

    // The file is put together from an async generator, which now never gives its first part
    await page.evaluate(() => {
      const { prototype } = Object.getPrototypeOf(async function* () {});
      prototype.next = () => new Promise(() => {});
    });
    await page.getByRole('button', { name: /^Export everything/ }).click();
    await expect(page.getByRole('button', { name: 'Export everything Preparing…' })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectRowsFit(page);
  });

  test('Your data opens from Settings and Back keeps the place in Settings', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 400 });
    await createRacePlan(page);
    await page.goto('/#/settings');
    const row = page.getByRole('link', { name: /^Your data/ });
    await expect(row).toBeVisible();
    // A tap during the page change would be tried again, from another scroll
    await expectStill(page);
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(0);

    await row.click();
    await expect(page).toHaveURL(/#\/settings\/data/);
    await expect(page.getByRole('heading', { level: 1, name: 'Your data' })).toBeVisible();

    await page.getByRole('link', { name: 'Back to Settings' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expectStill(page);
    expect(Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(1);
  });

  test('Your server in the browser shows Settings', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings/server');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page).toHaveURL(/#\/settings(\?|$)/);
  });
});
