import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test.describe('settings', () => {
  test('opens Settings from Today and goes back', async ({ page }) => {
    await createRacePlan(page);

    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/#\/settings/);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    await page.getByRole('main').getByRole('link', { name: 'Today' }).click();
    await expect(page).toHaveURL(/#\/today/);
  });

  test('Dark theme stays after a reload', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');

    await page.getByRole('radiogroup', { name: 'Theme' }).getByText('Dark').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(14, 14, 16)');
    await expect(page.getByRole('radiogroup', { name: 'Theme' }).getByLabel('Dark')).toBeChecked();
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
    await expect(page.getByText('Watch & Health')).toHaveCount(0);
    await expect(page.getByText('Apple Health')).toHaveCount(0);
    await expect(page.getByRole('switch')).toHaveCount(0);
  });
});
