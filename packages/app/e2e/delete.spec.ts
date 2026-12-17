import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createRacePlan, expectStep, seedRun, storedData } from './helpers';

const DELETED = 'Your data is deleted from this browser.';
const UNREADABLE = "Your saved plan couldn't be read, so let's set up a new one.";
// Setup saves these by itself, also right after a delete
const SETUP_KEYS = ['openrun.setupDraft', 'openrun.unit'];
const TRAINING_KEY = /^openrun\.(plan|runSummaries|track\.|fitness|archive)/;

const deleteRow = (page: Page) => page.getByRole('button', { name: 'Delete my data' });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Delete my data' });
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage));

async function deleteEverything(page: Page) {
  await deleteRow(page).click();
  // The page reloads itself; a hash change alone fires no load event
  const reloaded = page.waitForEvent('load');
  await sheet(page).getByRole('button', { name: 'Delete everything' }).click();
  await reloaded;
  await expectStep(page, 'kind');
}

async function expectOnlyOtherKeys(page: Page) {
  const keys = await storedKeys(page);
  expect(keys.filter((key) => TRAINING_KEY.test(key))).toEqual([]);
  expect(keys.filter((key) => !SETUP_KEYS.includes(key))).toEqual(['other.app']);
}

test.describe('delete', () => {
  test('deleting from Settings empties openRun and leaves other data alone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');
    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.evaluate(() => localStorage.setItem('other.app', 'kept'));
    await seedRun(page);
    const before = Object.keys(await storedData(page));
    expect(before).toContain('openrun.runSummaries');
    expect(before).toContain('openrun.theme');

    await deleteEverything(page);
    await expect(page.getByText(DELETED)).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    await expectOnlyOtherKeys(page);

    await page.goBack();
    await expectStep(page, 'kind');
    await expect(deleteRow(page)).toHaveCount(0);

    await page.reload();
    await expectStep(page, 'kind');
    await expect(page.getByRole('button', { name: /^Train for a race/ })).toBeVisible();
    await expect(page.getByText(DELETED)).toHaveCount(0);
    await expect(deleteRow(page)).toHaveCount(0);
    await expectOnlyOtherKeys(page);
  });

  test('a plan that cannot be read can be deleted from setup', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('openrun.plan', 'garbage'));
    await page.reload();
    await expect(page.getByText(UNREADABLE)).toBeVisible();

    await deleteEverything(page);

    await expect(page.getByText(DELETED)).toBeVisible();
    await expect(page.getByText(UNREADABLE)).toHaveCount(0);
    await expect(deleteRow(page)).toHaveCount(0);
    expect((await storedKeys(page)).filter((key) => TRAINING_KEY.test(key))).toEqual([]);
    await page.reload();
    await expect(page.getByRole('button', { name: /^Train for a race/ })).toBeVisible();
    await expect(page.getByText(UNREADABLE)).toHaveCount(0);
  });

  test('Cancel deletes nothing', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');
    const before = await storedData(page);

    await deleteRow(page).click();
    await sheet(page).getByRole('button', { name: 'Cancel' }).click();

    await expect(sheet(page)).toHaveCount(0);
    expect(await storedData(page)).toEqual(before);
  });
});
