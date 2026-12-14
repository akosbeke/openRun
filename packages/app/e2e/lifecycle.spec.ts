import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createRacePlan, expectToday } from './helpers';

// The day after the stored plan's race, as a Date at noon
async function dayAfterRace(page: Page): Promise<{ raceDate: string; after: Date }> {
  const raceDate = await page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
    return plan.request.race.date as string;
  });
  const after = new Date(`${raceDate}T12:00:00`);
  after.setDate(after.getDate() + 1);
  return { raceDate, after };
}

async function openAfterRace(page: Page) {
  await createRacePlan(page);
  const { after } = await dayAfterRace(page);
  await page.clock.setFixedTime(after);
  await page.goto('/#/today');
  await page.reload();
}

test.describe('plan lifecycle', () => {
  test('after race day Today shows the recovery', async ({ page }) => {
    await openAfterRace(page);

    await expectToday(page);
    await page.goto('/#/plan');
    await expect(page.getByRole('heading', { level: 1, name: 'Recovery plan' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Past plans' })).toBeVisible();
  });

  test('a past plan opens read-only', async ({ page }) => {
    await openAfterRace(page);
    await page.goto('/#/plan');

    const past = page.getByRole('region', { name: 'Past plans' });
    await expect(past).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adjust' })).toBeVisible();
    await past.getByRole('link').first().click();

    await expect(page).toHaveURL(/#\/past\//);
    await expect(page.getByRole('heading', { level: 1, name: 'Spring 10K' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adjust' })).toHaveCount(0);
  });
});
