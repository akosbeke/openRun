import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createRacePlan, isoDaysFromToday, runPanel } from './helpers';

const LONG_NAME = 'Frankfurt Mainova Half Marathon 2027';

async function expectNoSidewaysScroll(page: Page) {
  const { wide, shown } = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth,
    shown: document.documentElement.clientWidth,
  }));
  expect(wide).toBeLessThanOrEqual(shown);
}

test.describe('the day on Today', () => {
  test('a long race name wraps on Today and on its page on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await createRacePlan(page, 'km', LONG_NAME);
    await page.goto(`/#/today?date=${isoDaysFromToday(84)}`);
    const title = page.getByRole('heading', { level: 2 });
    await expect(title).toContainText(LONG_NAME);
    await expectNoSidewaysScroll(page);
    const overflow = await title.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.goto(`/#/today?date=${isoDaysFromToday(83)}`);
    await expect(page.getByRole('link', { name: new RegExp(LONG_NAME) })).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.goto(`/#/workout/${isoDaysFromToday(84)}-race-1`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(LONG_NAME);
    await expectNoSidewaysScroll(page);
  });

  test('a run is logged from Today, without leaving it', async ({ page }) => {
    await createRacePlan(page);
    const date = new URL(page.url()).hash.split('date=')[1] ?? '';
    await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
    await page.reload();
    await page.getByRole('button', { name: 'Log run' }).click();
    const sheet = page.getByRole('dialog', { name: 'Log run' });
    await sheet.getByRole('button', { name: 'Outdoors' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    await expect(runPanel(page)).toContainText('Done');
    await expect(page.getByRole('button', { name: 'How did it feel?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log run' })).toHaveCount(0);
  });

  test('a rest day in Plan opens on Today, and the Today button returns', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');
    const rest = page.getByRole('link', { name: /, rest$/ }).nth(5);
    const href = await rest.getAttribute('href');
    await rest.click();
    await expect.poll(() => new URL(page.url()).hash).toBe(href);
    await expect(page.getByRole('heading', { level: 2, name: 'Rest' })).toBeVisible();
    await page.getByRole('button', { name: 'Today' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    const today = page.getByRole('group', { name: 'Week' }).locator('[aria-current="date"]');
    await expect(today).toBeFocused();
  });
});
