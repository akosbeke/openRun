import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test.describe('fitness', () => {
  test('an updated race time shows on Activity and the Fitness page', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust plan' }).click();
    await page.getByRole('button', { name: /^Update race time/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Update race time' });
    await sheet
      .getByRole('group', { name: 'Result distance' })
      .getByRole('button', { name: '10K' })
      .click();
    await sheet.getByLabel('Time', { exact: true }).fill('48:30');
    await sheet.getByRole('button', { name: 'Preview change' }).click();
    await page
      .getByRole('dialog', { name: 'Proposed change' })
      .getByRole('button', { name: 'Apply' })
      .click();
    await expect(page.getByRole('dialog')).toBeHidden();

    const tabs = page.getByRole('navigation', { name: 'Main' });
    await tabs.getByRole('link', { name: 'Activity' }).click();
    const race = page.getByRole('region', { name: 'If you raced today' });
    await expect(race).toBeVisible();
    await expect(race.locator('.figure', { hasText: '10K' })).toContainText('48:30');

    await race.getByRole('link', { name: 'If you raced today' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fitness' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Estimated 10K/ })).toBeVisible();
    await expect(
      page.getByRole('listitem').filter({ hasText: /Update race time: 10 km in 48:30/ }),
    ).toBeVisible();
    await expect(tabs).toBeHidden();

    await page.getByRole('link', { name: 'Back to Activity' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  });
});
