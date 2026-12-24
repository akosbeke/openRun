import {
  createRacePlan,
  expectLastChange,
  undoOnlyChange,
  isoDaysFromToday,
  openAdjust,
  openAllWeeks,
  backToPlan,
} from './helpers';
import { expect, test } from './test';

test.describe('tune-up race', () => {
  test('a tune-up is added and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await openAdjust(page, 'Tune-up race');
    const sheet = page.getByRole('dialog', { name: 'Add a tune-up race' });
    await sheet.getByLabel('Date').fill(isoDaysFromToday(49));
    await sheet.getByLabel('5K', { exact: true }).check();
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Tune-up 5K');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await openAllWeeks(page);
    await expect(page.getByText(/^Tune-up · /)).toBeVisible();
    await backToPlan(page);
    await expectLastChange(page, /^Tune-up race: Tune-up 5K/);

    await undoOnlyChange(page);
    await openAllWeeks(page);
    await expect(page.getByText(/^Tune-up · /)).toHaveCount(0);
  });
});
