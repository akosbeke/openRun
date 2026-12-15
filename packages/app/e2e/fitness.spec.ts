import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test.describe('fitness', () => {
  test('an updated race time shows on Activity and the Fitness page', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust' }).click();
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
    await expect(page.getByRole('heading', { name: 'If you raced today' })).toBeVisible();
    await expect(page.locator('.fitness-time', { hasText: '10K' })).toContainText('48:30');

    await page.getByRole('link', { name: 'Fitness', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fitness' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Estimated 10K/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Update race time: 10 km in 48:30/ })).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Activity' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await page.getByRole('main').getByRole('link', { name: 'Activity' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  });
});
