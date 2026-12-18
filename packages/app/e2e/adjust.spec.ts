import type { Page } from '@playwright/test';
import { createRacePlan, historyEntries, weekDays } from './helpers';
import { expect, test } from './test';

const MAX_ROWS = 14;

// More, then Move to another day; false when the workout has no More or its week no free day
async function openMove(page: Page): Promise<boolean> {
  const more = page.getByRole('button', { name: 'More' });
  if (!(await more.isVisible())) return false;
  await more.click();
  const move = page.getByRole('button', { name: /^Move to another day/ });
  if (await move.isDisabled()) {
    await page.keyboard.press('Escape');
    return false;
  }
  await move.click();
  return true;
}

test.describe('adjusting a plan', () => {
  test('move a session, see the preview, apply, reload, undo', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/plan');
    const rows = weekDays(page).locator('a[href*="/workout/"]');
    await expect(rows.first()).toBeVisible();
    const found = await rows.evaluateAll((els) =>
      els.map((el) => ({
        href: el.getAttribute('href') ?? '',
        weekday: el.getAttribute('aria-label')?.split(' ')[0] ?? '',
      })),
    );

    // The first run with a free day in its week; the last days of a week can have none
    const dialog = page.getByRole('dialog', { name: 'Move to another day' });
    const options = dialog.getByRole('listitem').getByRole('button').and(page.locator(':enabled'));
    let original = '';
    let originalDay = '';
    for (const { href, weekday } of found.slice(0, MAX_ROWS)) {
      await page.goto(`/${href}`);
      if (await openMove(page)) {
        original = href;
        originalDay = weekday;
        break;
      }
    }
    if (original === '') throw new Error('No session in the first rows has a day to move to');
    const originalId = original.split('?')[0];
    const name = await page.getByRole('heading', { level: 1 }).innerText();
    const target = options.first();
    const title = await target.innerText();
    const day = title.slice(0, title.indexOf(' '));
    await target.click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Move');
    await expect(preview).toContainText('Applied changes go to Plan › History');
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(() => new URL(page.url()).hash).not.toBe(original);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    const movedId = new URL(page.url()).hash.split('?')[0];

    await page.goto('/#/plan');
    const originalRow = weekDays(page).locator(`a[href^="${originalId}?"]`);
    const label = historyEntries(page);
    await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
    await expect(label).toHaveText(new RegExp(`^Move .* to ${day}`));
    const movedRow = weekDays(page).locator(`a[href^="${movedId}?"]`);
    await expect(movedRow).toHaveAccessibleName(new RegExp(`^${day}`));

    await page.reload();
    await expect(label).toHaveText(new RegExp(`^Move .* to ${day}`));

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(label).toHaveCount(0);
    await expect(originalRow).toHaveAccessibleName(new RegExp(`^${originalDay}`));
    await originalRow.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  });

  test('update race time shows a preview and applies', async ({ page }) => {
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

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Update race time: 10 km in 48:30');
    await expect(preview.getByRole('listitem').first()).toBeVisible();
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(historyEntries(page)).toHaveText(/^Update race time/);
  });
});
