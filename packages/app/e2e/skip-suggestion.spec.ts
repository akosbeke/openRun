import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createRacePlan } from './helpers';

type Run = { id: string; date: string };

// The first run session of the stored plan
async function firstRun(page: Page): Promise<Run> {
  return page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
    const sessions = plan.weeks.flatMap((w: { sessions: unknown[] }) => w.sessions);
    const run = sessions.find((s: { kind: string }) => s.kind === 'run');
    return { id: run.id, date: run.date };
  });
}

// Logs the run as skipped and opens Today on that day
async function skipRun(page: Page, run: Run, reason: string) {
  await page.clock.setFixedTime(new Date(`${run.date}T12:00:00`));
  await page.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
  await page.getByRole('button', { name: 'Log run' }).click();
  const sheet = page.getByRole('dialog', { name: 'Log run' });
  await sheet.getByRole('button', { name: 'Skipped' }).click();
  await sheet.getByRole('group', { name: 'Reason' }).getByRole('button', { name: reason }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await page.goto(`/#/today?date=${run.date}`);
}

test.describe('skip suggestion', () => {
  test('a tired skip offers easing off, previewed and applied', async ({ page }) => {
    await createRacePlan(page);
    const run = await firstRun(page);
    await skipRun(page, run, 'Tired or sore');

    const card = page.locator('.pace-suggestion');
    await expect(card).toContainText('Ease off for a few days?');
    await card.getByRole('button', { name: 'Ease off' }).click();
    const sheet = page.getByRole('dialog', { name: 'Not feeling 100%' });
    await sheet.getByRole('button', { name: 'Preview change' }).click();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Not feeling 100%');
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await expect(page.locator('.pace-suggestion')).toHaveCount(0);
    await page.goto(`/#/plan?date=${run.date}`);
    await expect(page.locator('.history-label')).toHaveText(/^Not feeling 100%/);
  });

  test('an ill skip offers days off, and Not now keeps the card hidden after reload', async ({
    page,
  }) => {
    await createRacePlan(page);
    const run = await firstRun(page);
    await skipRun(page, run, 'Ill');

    const card = page.locator('.pace-suggestion');
    await expect(card).toContainText('Take a few days off?');
    await card.getByRole('button', { name: 'Not now' }).click();
    await expect(card).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.pace-suggestion')).toHaveCount(0);
  });
});
