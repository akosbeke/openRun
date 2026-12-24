import {
  backToPlan,
  createRacePlan,
  expectLastChange,
  openFromPlan,
  undoOnlyChange,
} from './helpers';
import { expect, test } from './test';

test.describe('race forecast', () => {
  test('race plan shows forecast and a goal set in Adjust', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    const forecast = page.locator('.figure', { hasText: 'Estimated finish' });
    await expect(forecast.locator('.figure-value')).toHaveText(/^\d{1,2}:\d{2}–\d{1,2}:\d{2}$/);
    await openFromPlan(page, 'Paces and zones');
    await expect(page.getByText('Fitness today')).toBeVisible();
    await expect(page.getByText('from the 10K time you entered')).toBeVisible();
    await backToPlan(page);
    await expect(page.getByText('Your goal', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Adjust plan' }).click();
    await page.getByRole('button', { name: /^Goal time/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Goal time' });
    await sheet.getByLabel('Time').fill('50:00');
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText('Your goal', { exact: true })).toBeVisible();
    await expect(page.getByText('50:00', { exact: true })).toBeVisible();
    await expectLastChange(page, /^Goal time: 50:00/);

    await undoOnlyChange(page);
    await expect(page.getByText('Your goal', { exact: true })).toHaveCount(0);
  });
});
