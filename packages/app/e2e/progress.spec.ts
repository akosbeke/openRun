import { expect, test } from '@playwright/test';
import { createRacePlan, isoDaysFromToday } from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };

// Today, a week ago (the previous Monday week) and the 15th of last month
function runDates(): { today: string; weekAgo: string; lastMonth: string } {
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  const pad = (v: number) => String(v).padStart(2, '0');
  return {
    today: isoDaysFromToday(0),
    weekAgo: isoDaysFromToday(-7),
    lastMonth: `${lastMonth.getFullYear()}-${pad(lastMonth.getMonth() + 1)}-15`,
  };
}

test.describe('Progress', () => {
  test('steps through periods and opens the records', async ({ page }) => {
    await createRacePlan(page);

    const dates = runDates();
    const km = { today: 5, weekAgo: 8, lastMonth: 10 };
    await page.addInitScript(
      ({ record, dates, km }) => {
        // JSON drops the undefined fields: a summary has no track, and these runs no plan
        const summary = { ...record, track: undefined, planned: undefined };
        const runs = (Object.keys(dates) as (keyof typeof dates)[]).map((key) => ({
          ...summary,
          id: `run-${key}`,
          date: dates[key],
          start: `${dates[key]}T07:00:00.000Z`,
          end: `${dates[key]}T08:00:00.000Z`,
          distanceM: km[key] * 1000,
          movingS: km[key] * 330,
          elapsedS: km[key] * 330,
          hasTrack: false,
          bests: [],
        }));
        localStorage.setItem('openrun.runSummaries', JSON.stringify(runs));
      },
      { record: run, dates, km },
    );
    await page.goto('/');

    const tabs = page.getByRole('navigation', { name: 'Main' });
    await tabs.getByRole('link', { name: 'Activity' }).click();
    const period = page.getByRole('group', { name: 'Period' });
    const title = page.locator('.volume-title');
    const stat = (name: string) =>
      page.locator('.volume-stat', { hasText: name }).locator('.volume-stat-value');

    await expect(period.getByRole('button', { name: 'Month' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const month = new Date().toLocaleString('en-GB', { month: 'long', year: 'numeric' });
    await expect(title).toHaveText(month);
    const sameMonth = dates.weekAgo.slice(0, 7) === dates.today.slice(0, 7);
    await expect(stat('Distance')).toHaveText(sameMonth ? '13.0 km' : '5.0 km');
    await expect(stat('Runs')).toHaveText(sameMonth ? '2' : '1');

    await period.getByRole('button', { name: 'Week' }).click();
    await expect(stat('Distance')).toHaveText('5.0 km');
    const thisWeek = await title.textContent();
    await page.getByRole('button', { name: 'Previous period' }).click();
    await expect(title).not.toHaveText(thisWeek ?? '');
    await expect(title).toHaveText(/^\d{1,2}( \w{3})?–\d{1,2} \w{3}$/);
    await expect(stat('Distance')).toHaveText('8.0 km');
    await expect(stat('Runs')).toHaveText('1');

    await period.getByRole('button', { name: 'All time' }).click();
    await expect(title).toHaveText('All time');
    await expect(page.getByRole('button', { name: 'Previous period' })).toHaveCount(0);
    await expect(stat('Distance')).toHaveText('23.0 km');

    await page.getByRole('link', { name: 'All records' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Records' })).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Activity' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('main').getByRole('link', { name: 'Activity' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
    await expect(period.getByRole('button', { name: 'All time' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
