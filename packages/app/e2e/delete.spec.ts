import type { Page } from '@playwright/test';
import { createRacePlan, seedRun, storedData } from './helpers';
import { expect, test } from './test';

const DELETED = 'Your data is deleted from this browser.';
const UNREADABLE = "Your saved plan couldn't be read. Start a new plan when you're ready.";
const TRAINING_KEY = /^plansays\.(plan|runSummaries|track\.|fitness|archive)/;

const startPlan = (page: Page) => page.getByRole('button', { name: 'Start a plan' });
const deleteRow = (page: Page) => page.getByRole('button', { name: 'Delete my data' });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Delete my data' });
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage));

async function deleteEverything(page: Page) {
  await deleteRow(page).click();
  // The page reloads itself; a hash change alone fires no load event
  const reloaded = page.waitForEvent('load');
  await sheet(page).getByRole('button', { name: 'Delete everything' }).click();
  await reloaded;
  await expect(page).toHaveURL(/#\/today$/);
  await expect(startPlan(page)).toBeVisible();
}

async function expectOnlyOtherKeys(page: Page) {
  const keys = await storedKeys(page);
  expect(keys.filter((key) => TRAINING_KEY.test(key))).toEqual([]);
  expect(keys.sort()).toEqual(['other.app', 'plansays.format']);
}

test.describe('delete', () => {
  test('deleting from Settings empties Plan Says Run and leaves other data alone', async ({
    page,
  }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');
    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.evaluate(() => localStorage.setItem('other.app', 'kept'));
    await seedRun(page);
    const before = Object.keys(await storedData(page));
    expect(before).toContain('plansays.runSummaries');
    expect(before).toContain('plansays.theme');

    await page.getByRole('link', { name: /^Your data/ }).click();
    await deleteEverything(page);
    await expect(page.getByText(DELETED)).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    await expectOnlyOtherKeys(page);

    // Today took the place of Your data, so Back lands on Settings
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Your data/ })).toBeVisible();

    await page.goto('/#/today');
    await page.reload();
    await expect(startPlan(page)).toBeVisible();
    await expect(page.getByText(DELETED)).toHaveCount(0);
    await expect(deleteRow(page)).toHaveCount(0);
    await expectOnlyOtherKeys(page);
  });

  test('a plan that cannot be read can be deleted from Settings', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('plansays.plan', 'garbage'));
    await page.reload();
    await expect(page.getByText(UNREADABLE)).toBeVisible();

    await page.goto('/#/settings/data');
    await deleteEverything(page);

    await expect(page.getByText(DELETED)).toBeVisible();
    await expect(page.getByText(UNREADABLE)).toHaveCount(0);
    await expect(deleteRow(page)).toHaveCount(0);
    expect((await storedKeys(page)).filter((key) => TRAINING_KEY.test(key))).toEqual([]);
    await page.reload();
    await expect(startPlan(page)).toBeVisible();
    await expect(page.getByText(UNREADABLE)).toHaveCount(0);
  });

  test('Cancel deletes nothing', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings/data');
    const before = await storedData(page);

    await deleteRow(page).click();
    await sheet(page).getByRole('button', { name: 'Cancel' }).click();

    await expect(sheet(page)).toHaveCount(0);
    expect(await storedData(page)).toEqual(before);
  });
});
