import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  createRacePlan,
  expectFiguresFit,
  expectNoSidewaysScroll,
  isoDaysFromToday,
} from './helpers';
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

// Saved runs, each with its date and distance
async function seedRuns(page: Page, runs: readonly { id: string; date: string; km: number }[]) {
  await page.addInitScript(
    ({ record, runs }) => {
      // JSON drops the undefined fields: a summary has no track, and these runs no plan
      const summary = { ...record, track: undefined, planned: undefined };
      const saved = runs.map(({ id, date, km }) => ({
        ...summary,
        id,
        date,
        start: `${date}T07:00:00.000Z`,
        end: `${date}T08:00:00.000Z`,
        distanceM: km * 1000,
        movingS: km * 330,
        elapsedS: km * 330,
        hasTrack: false,
        bests: [],
      }));
      localStorage.setItem('openrun.runSummaries', JSON.stringify(saved));
    },
    { record: run, runs },
  );
}

test.describe('Progress', () => {
  test('steps through periods and opens the records', async ({ page }) => {
    await createRacePlan(page);

    const dates = runDates();
    const km = { today: 5, weekAgo: 8, lastMonth: 10 };
    await seedRuns(
      page,
      (Object.keys(dates) as (keyof typeof dates)[]).map((key) => ({
        id: `run-${key}`,
        date: dates[key],
        km: km[key],
      })),
    );
    await page.goto('/');

    const tabs = page.getByRole('navigation', { name: 'Main' });
    await tabs.getByRole('link', { name: 'Activity' }).click();
    const period = page.getByRole('group', { name: 'Period' });
    const volume = page.getByRole('region', { name: 'Volume' });
    const title = volume.locator('[aria-live="polite"]');
    const stat = (name: string) => volume.getByText(name, { exact: true }).locator('..');

    await expect(period.getByRole('button', { name: 'Month' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const month = new Date().toLocaleString('en-GB', { month: 'long', year: 'numeric' });
    await expect(title).toHaveText(month);
    const sameMonth = dates.weekAgo.slice(0, 7) === dates.today.slice(0, 7);
    await expect(stat('Distance')).toHaveText(sameMonth ? 'Distance 13.0 km' : 'Distance 5.0 km');
    await expect(stat('Runs')).toHaveText(sameMonth ? 'Runs 2' : 'Runs 1');

    await period.getByRole('button', { name: 'Week' }).click();
    await expect(stat('Distance')).toHaveText('Distance 5.0 km');
    const thisWeek = await title.textContent();
    await page.getByRole('button', { name: 'Previous period' }).click();
    await expect(title).not.toHaveText(thisWeek ?? '');
    await expect(title).toHaveText(/^\d{1,2}( \w{3})?–\d{1,2} \w{3}$/);
    await expect(stat('Distance')).toHaveText('Distance 8.0 km');
    await expect(stat('Runs')).toHaveText('Runs 1');

    await period.getByRole('button', { name: 'All' }).click();
    await expect(title).toHaveText('All time');
    await expect(page.getByRole('button', { name: 'Previous period' })).toHaveCount(0);
    await expect(stat('Distance')).toHaveText('Distance 23.0 km');

    const records = page.getByRole('link', { name: 'Records', exact: true });
    // Away from the tab bar, which lies over the end of the screen
    await records.evaluate((link) => link.scrollIntoView({ block: 'center' }));
    // The table under the link must not take the taps on its lower edge
    const tappable = await records.evaluate((link) => {
      const { left, bottom } = link.getBoundingClientRect();
      return document.elementFromPoint(left + 20, bottom - 0.5) === link;
    });
    expect(tappable).toBe(true);
    await records.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Records' })).toBeVisible();
    await expect(tabs).toBeHidden();
    await page.getByRole('link', { name: 'Back to Activity' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
    await expect(period.getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('a long history fits at 375 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await createRacePlan(page);
    // The twelve years up to this one, 1,418 km in all. On 1 January, so no run is still to come
    const firstYear = new Date().getFullYear() - 11;
    await seedRuns(
      page,
      Array.from({ length: 12 }, (_, i) => ({
        id: `run-${firstYear + i}`,
        date: `${firstYear + i}-01-01`,
        km: i === 11 ? 120 : 118,
      })),
    );
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Activity' })
      .click();
    await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'All' }).click();

    const volume = page.getByRole('region', { name: 'Volume' });
    await expect(volume.getByText('Distance', { exact: true }).locator('..')).toHaveText(
      'Distance 1,418 km',
    );
    await expectFiguresFit(volume);
    const allTime = page.getByRole('region', { name: 'All time' });
    await expect(allTime.getByText('Distance', { exact: true }).locator('..')).toHaveText(
      'Distance 1,418 km',
    );
    await expectFiguresFit(allTime);
    await expectNoSidewaysScroll(page);
    const boxes = await volume.locator('.volume-label').evaluateAll((labels) =>
      labels.map((label) => {
        // The text itself: a label's cell can be narrower than its text
        const range = document.createRange();
        range.selectNodeContents(label);
        const { left, right } = range.getBoundingClientRect();
        return { text: label.textContent, left, right };
      }),
    );
    expect(boxes).toHaveLength(12);
    for (const [i, box] of boxes.entries()) {
      const next = boxes[i + 1];
      if (next !== undefined) expect(box.right).toBeLessThanOrEqual(next.left);
    }
  });
});
