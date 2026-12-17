import { expect, test } from '@playwright/test';
import { createRacePlan, historyEntries, weekDays } from './helpers';

test.describe('change running days', () => {
  test('new days are previewed, applied and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust plan' }).click();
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
    await expect(historyEntries(page)).toHaveText(/^Change running days: from /);
    const run = (weekday: string) =>
      weekDays(page)
        .nth(3)
        .getByRole('link', { name: new RegExp(`^${weekday} `) })
        .and(page.locator('a[href*="/workout/"]'));
    await expect(run('Wednesday')).toHaveCount(1);
    await expect(run('Thursday')).toHaveCount(0);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(historyEntries(page)).toHaveCount(0);
    await expect(run('Thursday')).toHaveCount(1);
    await expect(run('Wednesday')).toHaveCount(0);
  });
});
