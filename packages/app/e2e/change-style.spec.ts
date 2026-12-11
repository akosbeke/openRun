import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test.describe('change volume and difficulty', () => {
  test('a new difficulty is previewed, applied and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Adjust' }).click();
    await page.getByRole('button', { name: /^Volume and difficulty/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Volume and difficulty' });
    // Setup recommends Balanced for a Regular runner
    await sheet
      .getByRole('group', { name: 'Difficulty', exact: true })
      .getByRole('button', { name: /^Challenging/ })
      .click();
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Volume and difficulty: from');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('.history-label')).toHaveText(/^Volume and difficulty: from /);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.history-label')).toHaveCount(0);
  });
});
