import { createRacePlan, expectLastChange, undoOnlyChange, openAdjust } from './helpers';
import { expect, test } from './test';

test.describe('change volume and difficulty', () => {
  test('a new difficulty is previewed, applied and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await openAdjust(page, 'Volume and difficulty');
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
    await expectLastChange(page, /^Volume and difficulty: from /);

    await undoOnlyChange(page);
  });
});
