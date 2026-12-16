import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createRacePlan } from './helpers';

// Logs the first run as done, then sets the clock to the given number of days after it
async function daysAfterLastRun(page: Page, days: number) {
  const date = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
    const run = stored.plan.weeks
      .flatMap((w: { sessions: unknown[] }) => w.sessions)
      .find((s: { kind: string }) => s.kind === 'run');
    stored.plan.log = [
      { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors', effort: 5 },
    ];
    localStorage.setItem('openrun.plan', JSON.stringify(stored));
    return run.date as string;
  });
  const today = new Date(`${date}T12:00:00`);
  today.setDate(today.getDate() + days);
  await page.clock.setFixedTime(today);
  await page.goto('/#/today');
  await page.reload();
}

test.describe('missed runs', () => {
  test('easing back in is previewed, applied and undone', async ({ page }) => {
    await createRacePlan(page);
    await daysAfterLastRun(page, 10);

    const card = page.getByRole('region', { name: 'Missed runs' });
    await expect(card).toContainText('Ease back in?');
    await card.getByRole('button', { name: 'Ease back in' }).click();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Ease back in');
    await expect(preview.locator('.preview-row').first()).toBeVisible();
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('region', { name: 'Missed runs' })).toHaveCount(0);

    await page.goto('/#/plan');
    await expect(
      page.locator('.plan-week-note', { hasText: 'Building back' }).first(),
    ).toBeVisible();
    await expect(page.locator('.history-label')).toHaveText(/^Ease back in/);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.history-label')).toHaveCount(0);
    await expect(page.locator('.plan-week-note', { hasText: 'Building back' })).toHaveCount(0);
    await page.goto('/#/today');
    await expect(page.getByRole('region', { name: 'Missed runs' })).toContainText('Ease back in?');
  });

  test('two weeks off warns about race day without a goal time to change', async ({ page }) => {
    await createRacePlan(page);
    await daysAfterLastRun(page, 15);

    await page
      .getByRole('region', { name: 'Missed runs' })
      .getByRole('button', { name: 'Ease back in' })
      .click();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText(
      'This leaves little time before race day. Expect a slower race than planned.',
    );
    await expect(preview.getByRole('button', { name: 'Change goal time' })).toHaveCount(0);
    await expect(preview.getByRole('button', { name: 'Update race time' })).toHaveCount(0);
  });
});
