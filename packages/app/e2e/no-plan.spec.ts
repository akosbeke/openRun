import { expectStep, expectStill, tab } from './helpers';
import { expect, test } from './test';

test.describe('without a plan', () => {
  test('the first open lands on Today with a way to start a plan', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a plan' })).toBeVisible();
    await expect(page).not.toHaveURL(/#\/setup/);
  });

  test('Activity and Settings open', async ({ page }) => {
    await page.goto('/');
    await tab(page, 'Activity').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
    await tab(page, 'Today').click();
    await expectStill(page);
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  test('Start a plan opens setup, and Close goes back to Today', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start a plan' }).click();
    await expectStep(page, 'kind');
    await expectStill(page);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a plan' })).toBeVisible();
    // Back on the first entry, with nothing behind it
    expect(await page.evaluate(() => history.state)).toEqual({ index: 0 });
  });
});
