import type { Page } from '@playwright/test';
import { createRacePlan, historyEntries, pacedQualityRuns } from './helpers';
import { expect, test } from './test';

const dayBefore = (date: string): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

// A 3 h hike the day before the plan's first paced quality run, opened on that day
async function afterBigHike(page: Page): Promise<string> {
  await createRacePlan(page);
  const [quality] = await pacedQualityRuns(page);
  if (!quality) throw new Error('the plan has no quality run');
  const date = dayBefore(quality.date);
  const hike = {
    id: 'hike-1',
    source: { bundleId: 'com.apple.health.workout', app: 'Workout' },
    start: `${date}T08:00:00.000Z`,
    end: `${date}T11:00:00.000Z`,
    date,
    type: 'hike',
    durationS: 3 * 3600,
  };
  await page.evaluate(
    (text) => localStorage.setItem('openrun.activities', text),
    JSON.stringify([hike]),
  );
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await page.goto(`/#/today?date=${date}`);
  // The app reads the clock at launch
  await page.reload();
  return date;
}

test.describe('activity suggestion', () => {
  test('a big hike before a workout offers an easy run, previewed and applied', async ({
    page,
  }) => {
    const date = await afterBigHike(page);

    const card = page.getByRole('region', { name: 'Big activity' });
    await expect(card).toContainText('Your 3 h hike today was');
    await card.getByRole('button', { name: 'Make it easy' }).click();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('Ease after your hike');
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await expect(page.getByRole('region', { name: 'Big activity' })).toHaveCount(0);
    await page.goto(`/#/plan?date=${date}`);
    await expect(historyEntries(page)).toHaveText(/^Ease after your hike/);
  });

  test('Not now keeps the card hidden after reload', async ({ page }) => {
    await afterBigHike(page);

    const card = page.getByRole('region', { name: 'Big activity' });
    await card.getByRole('button', { name: 'Not now' }).click();
    await expect(card).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('region', { name: 'Activities' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Big activity' })).toHaveCount(0);
  });
});
