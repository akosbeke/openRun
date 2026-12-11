import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test.describe('adjusting a plan', () => {
  test('move a session, see the preview, apply, reload, undo', async ({ page }) => {
    await createRacePlan(page);
    const name = await page.getByRole('heading', { level: 1 }).innerText();
    await page.getByRole('link', { name: 'Full workout' }).click();
    const original = new URL(page.url()).hash;

    await page.getByRole('button', { name: 'Move to…' }).click();
    const target = page
      .getByRole('dialog', { name: 'Move to another day' })
      .getByRole('button')
      .and(page.locator(':enabled'))
      .first();
    const title = await target.locator('.adjust-option-title').innerText();
    const day = title.slice(0, title.indexOf(' '));
    await target.click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Move');
    await expect(preview).toContainText('Applied changes go to Plan › History');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page).not.toHaveURL(new RegExp(`${original}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    const movedId = new URL(page.url()).hash.split('?')[0];

    await page.goto('/#/plan');
    const label = page.locator('.history-label');
    await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
    await expect(label).toHaveText(new RegExp(`^Move .* to ${day}`));
    await expect(page.locator(`a.plan-row[href^="${movedId}?"]`)).toContainText(day.slice(0, 3));

    await page.reload();
    await expect(label).toHaveText(new RegExp(`^Move .* to ${day}`));

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(label).toHaveCount(0);
    await page.goto(`/${original}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  });

  test('update race time shows a preview and applies', async ({ page }) => {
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

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Update race time: 10 km in 48:30');
    await expect(preview.locator('.preview-row').first()).toBeVisible();
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('.history-label')).toHaveText(/^Update race time/);
  });
});
