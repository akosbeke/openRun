import {
  createRacePlan,
  expectLastChange,
  isoDaysFromToday,
  undoOnlyChange,
  openAdjust,
  openAllWeeks,
  backToPlan,
} from './helpers';
import { expect, test } from './test';

test.describe('time off', () => {
  test('a break is previewed, applied and undone', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await page.getByRole('button', { name: 'Going away' }).click();
    const sheet = page.getByRole('dialog', { name: 'Going away' });
    await sheet.getByLabel('From').fill(isoDaysFromToday(7));
    await sheet.getByLabel('To').fill(isoDaysFromToday(13));
    await sheet.getByLabel("No, it's a break").check();
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Going away');
    await expect(preview.getByRole('listitem').first()).toBeVisible();
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await openAllWeeks(page);
    const away = page.getByText(/ · Away$/);
    await expect(away.first()).toBeVisible();
    await backToPlan(page);
    await expectLastChange(page, /^Going away/);

    await undoOnlyChange(page);
    await openAllWeeks(page);
    await expect(away).toHaveCount(0);
  });

  test('easing off is applied', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');

    await openAdjust(page, 'Not feeling 100%');
    const sheet = page.getByRole('dialog', { name: 'Not feeling 100%' });
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Not feeling 100% · 5 days');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expectLastChange(page, /^Not feeling 100%/);
    await openAllWeeks(page);
    await expect(page.getByText(/ · Easing off$/).first()).toBeVisible();
  });
});
