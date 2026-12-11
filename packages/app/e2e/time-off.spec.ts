import { expect, test } from '@playwright/test';
import { createRacePlan, isoDaysFromToday } from './helpers';

test.describe('time off', () => {
  test('a break is previewed, applied and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust' }).click();
    await page.getByRole('button', { name: /^Going away/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Going away' });
    await sheet.getByLabel('From').fill(isoDaysFromToday(7));
    await sheet.getByLabel('To').fill(isoDaysFromToday(13));
    await sheet.getByLabel("No, it's a break").check();
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Going away');
    await expect(preview.locator('.preview-row').first()).toBeVisible();
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    const away = page.locator('.plan-week-note', { hasText: 'Away' });
    await expect(away.first()).toBeVisible();
    await expect(page.locator('.history-label')).toHaveText(/^Going away/);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.history-label')).toHaveCount(0);
    await expect(away).toHaveCount(0);
  });

  test('easing off is applied', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust' }).click();
    await page.getByRole('button', { name: /^Not feeling 100%/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Not feeling 100%' });
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Not feeling 100% · 5 days');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('.history-label')).toHaveText(/^Not feeling 100%/);
    await expect(page.locator('.plan-week-note', { hasText: 'Easing off' }).first()).toBeVisible();
  });
});
