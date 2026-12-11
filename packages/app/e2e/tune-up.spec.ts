import { expect, test } from '@playwright/test';
import { createRacePlan, isoDaysFromToday } from './helpers';

test.describe('tune-up race', () => {
  test('a tune-up is added and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust' }).click();
    await page.getByRole('button', { name: /^Add a tune-up race/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Add a tune-up race' });
    await sheet.getByLabel('Date').fill(isoDaysFromToday(49));
    await sheet.getByLabel('5K', { exact: true }).check();
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Tune-up 5K');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText(/^Tune-up · /)).toBeVisible();
    await expect(page.locator('.history-label')).toHaveText(/^Tune-up race: Tune-up 5K/);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.history-label')).toHaveCount(0);
    await expect(page.getByText(/^Tune-up · /)).toHaveCount(0);
  });
});
