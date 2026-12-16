import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test.describe('change running days', () => {
  test('new days are previewed, applied and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust' }).click();
    await page.getByRole('button', { name: /^Change running days/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Change running days' });
    const available = sheet.getByRole('group', { name: 'Days you can run', exact: true });
    // The setup answers are Tue, Thu, Sat and Sun with the long run on Sunday
    await available.getByRole('button', { name: 'Thursday' }).click();
    await available.getByRole('button', { name: 'Wednesday' }).click();
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Change running days: from');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('.history-label')).toHaveText(/^Change running days: from /);
    const run = (weekday: string) =>
      page
        .locator('.plan-week')
        .nth(3)
        .locator('a.plan-row[href*="/workout/"]')
        .filter({ has: page.locator('.plan-weekday', { hasText: new RegExp(`^${weekday}$`) }) });
    await expect(run('Wed')).toHaveCount(1);
    await expect(run('Thu')).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.history-label')).toHaveCount(0);
    await expect(run('Thu')).toHaveCount(1);
    await expect(run('Wed')).toHaveCount(0);
  });
});
