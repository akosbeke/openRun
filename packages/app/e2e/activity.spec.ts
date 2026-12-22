import {
  createRacePlan,
  expectFiguresFit,
  isoDaysFromToday,
  expectNoSidewaysScroll,
  expectStill,
  scrollY,
  seedRun,
  tab,
} from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';

test.describe('Activity', () => {
  test('lists a run, sets zones from the run screen and deletes the run', async ({ page }) => {
    await createRacePlan(page);

    // Seed once: a reload after the delete must not bring the run back
    await page.addInitScript((record) => {
      if (localStorage.getItem('openrun.runSummaries') !== null) return;
      const { track, ...summary } = record;
      localStorage.setItem(`openrun.track.${record.id}`, JSON.stringify(track));
      localStorage.setItem(
        'openrun.runSummaries',
        JSON.stringify([{ ...summary, hasTrack: true, bests: [] }]),
      );
    }, run);
    await page.goto('/');

    await page.getByRole('link', { name: 'Activity' }).click();
    await page.getByRole('link', { name: /Split tempo/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Split tempo' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Plan vs actual' })).toBeVisible();
    await expect(page.getByRole('row', { name: /^Rep 1/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Splits' })).toBeVisible();

    const setMax = page.getByRole('link', { name: 'Set your max heart rate' });
    await expect(setMax).toBeVisible();
    await setMax.click();
    await expect(page).toHaveURL(/#\/zones/);
    await page.getByLabel('Max heart rate').fill('198');
    await page.getByRole('link', { name: 'Back to Run' }).click();

    const zones = page.getByRole('region', { name: 'Heart rate zones' }).getByRole('listitem');
    await expect(zones).toHaveText(
      [1, 2, 3, 4, 5].map((n) => new RegExp(`^Z${n}Zone ${n}\\d+:\\d\\d\\d+%$`)),
    );
    await expect(page.getByRole('link', { name: 'Edit zones' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete run' }).click();
    await page
      .getByRole('dialog', { name: 'Delete this run?' })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();

    await expect(page).toHaveURL(/#\/activity/);
    await expect(page.getByText('No runs yet.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Split tempo/ })).toHaveCount(0);

    expect(
      await page.evaluate((id) => localStorage.getItem(`openrun.track.${id}`), run.id),
    ).toBeNull();

    await page.reload();
    await expect(page.getByText('No runs yet.')).toBeVisible();
  });

  test('Recent shows 5, and See all lists every run by month', async ({ page }) => {
    await createRacePlan(page);
    const runs = Array.from({ length: 7 }, (_, i) => {
      const date = isoDaysFromToday(-1 - 10 * i);
      return {
        ...run,
        track: undefined,
        id: `run-${i}`,
        date,
        start: `${date}T07:00:00.000Z`,
        end: `${date}T07:40:00.000Z`,
        hasTrack: false,
        bests: [],
      };
    });
    await page.evaluate(
      (text) => localStorage.setItem('openrun.runSummaries', text),
      JSON.stringify(runs),
    );
    await page.reload();

    await page.getByRole('link', { name: 'Activity' }).click();
    const recent = page.getByRole('region', { name: 'Recent' });
    await expect(recent.getByRole('listitem')).toHaveCount(5);
    await recent.getByRole('link', { name: 'See all activities' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'All activities' })).toBeVisible();
    await expect(page.locator('.past-run-list').getByRole('listitem')).toHaveCount(7);
    await expectNoSidewaysScroll(page);
    await page.getByRole('link', { name: 'Back to Activity' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  });

  test('Back from a run returns to its row in all activities', async ({ page }) => {
    await createRacePlan(page);
    const runs = Array.from({ length: 300 }, (_, i) => {
      const date = isoDaysFromToday(-1 - 2 * i);
      return {
        ...run,
        track: undefined,
        id: `run-${i}`,
        date,
        start: `${date}T07:00:00.000Z`,
        end: `${date}T07:40:00.000Z`,
        hasTrack: false,
        bests: [],
      };
    });
    await page.evaluate(
      (text) => localStorage.setItem('openrun.runSummaries', text),
      JSON.stringify(runs),
    );
    await page.goto('/#/activities');
    await page.reload();

    const row = page.locator('a[href^="#/run/run-250?"]');
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expectStill(page);
    const before = await row.boundingBox();
    await row.click();
    await page.getByRole('link', { name: 'Back to All activities' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'All activities' })).toBeVisible();
    await expectStill(page);
    expect((await row.boundingBox())?.y).toBeCloseTo(before?.y ?? NaN, 0);
  });

  test('a hike from Health shows on its day and with the runs', async ({ page }) => {
    await createRacePlan(page);
    const date = isoDaysFromToday(0);
    const hike = {
      id: 'hike-1',
      source: { bundleId: 'com.apple.health.workout', app: 'Workout' },
      start: `${date}T00:01:00.000Z`,
      end: `${date}T00:02:00.000Z`,
      date,
      type: 'hike',
      durationS: 10920,
      distanceM: 12000,
      avgHr: 118,
      ascentM: 640,
    };
    await page.evaluate(
      (text) => localStorage.setItem('openrun.activities', text),
      JSON.stringify([hike]),
    );
    await seedRun(page);

    // A new plan opens on its first run, which can be after today
    await page.goto(`/#/today?date=${date}`);
    const today = page.getByRole('region', { name: 'Activities' });
    await expect(today.getByText('Hike')).toBeVisible();
    await expect(today.getByText('640 m climb · 118 bpm')).toBeVisible();

    await tab(page, 'Activity').click();
    const recent = page.getByRole('region', { name: 'Recent' });
    await expect(recent.getByRole('listitem')).toHaveCount(2);
    await expect(recent.getByRole('listitem').first()).toContainText('Hike');
    await expect(recent.getByText('12.00 km')).toBeVisible();
    await expect(recent.getByRole('link')).toHaveCount(1);
    await expectNoSidewaysScroll(page);
  });

  test('a run shows its best efforts and which are your records', async ({ page }) => {
    await createRacePlan(page);
    await seedRun(page);
    await tab(page, 'Activity').click();
    await page.getByRole('link', { name: /Split tempo/ }).click();

    const bests = page.getByRole('region', { name: 'Best efforts' }).getByRole('listitem');
    await expect(bests).toHaveCount(3);
    await expect(bests.nth(0)).toContainText('1K');
    await expect(bests.nth(1)).toContainText('1 mile');
    await expect(bests.nth(2)).toContainText('5K');
    // The only run holds every record
    await expect(bests.filter({ hasText: 'Your record' })).toHaveCount(3);
    await expectNoSidewaysScroll(page);
  });

  test('an indoor run shows its best efforts but no records', async ({ page }) => {
    await createRacePlan(page);
    await seedRun(page, { ...run, location: 'indoor' });
    await tab(page, 'Activity').click();
    await page.getByRole('link', { name: /Split tempo/ }).click();

    const panel = page.getByRole('region', { name: 'Best efforts' });
    await expect(panel.getByRole('listitem')).toHaveCount(3);
    await expect(panel.getByText('Your record')).toHaveCount(0);
    await expect(
      panel.getByText("From your watch's distance, so these don't count as records."),
    ).toBeVisible();
  });

  test('Back from the zones keeps the place on a run', async ({ page }) => {
    await createRacePlan(page);
    await seedRun(page);
    await page.evaluate(() => localStorage.setItem('openrun.hr', JSON.stringify({ maxHr: 198 })));
    await page.reload();
    await tab(page, 'Activity').click();
    await page.getByRole('link', { name: /Split tempo/ }).click();
    const zones = page.getByRole('link', { name: 'Edit zones' });
    await zones.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expectStill(page);
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(300);
    await zones.click();
    await expect(page).toHaveURL(/#\/zones/);
    await expectStill(page);

    await page.getByRole('link', { name: 'Back to Run' }).click();

    await expect(zones).toBeInViewport();
    await expectStill(page);
    expect(await scrollY(page)).toBe(before);
  });

  test('the figures of a slow marathon fit at 375 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await createRacePlan(page);
    const last = run.track.at(-1);
    if (!last) throw new Error('The fixture has no track');
    const [distanceM, movingS] = [42_195, 26_160];
    await seedRun(page, {
      ...run,
      distanceM,
      movingS,
      elapsedS: movingS,
      end: new Date(Date.parse(run.start) + movingS * 1000).toISOString(),
      effort: 10,
      track: run.track.map(({ t, d, hr }) => ({
        t: (t / last.t) * movingS,
        d: (d / last.d) * distanceM,
        hr,
      })),
    });
    await tab(page, 'Activity').click();
    await page.getByRole('link', { name: /Split tempo/ }).click();
    await expect(page.getByRole('row', { name: /^42 / })).toBeVisible();
    await expectStill(page);

    const panel = page.locator('.panel').filter({ hasText: 'Avg pace' });
    const figures = panel.locator('.figure');
    await expect(figures).toHaveText([
      'Distance 42.20 km',
      'Time 7:16:00',
      'Avg pace 10:20 /km',
      /^Avg HR \d{3} bpm$/,
      'Effort 10 /10',
    ]);
    await expectFiguresFit(panel);
    await expectNoSidewaysScroll(page);
  });

  test('deletes a run opened from Records', async ({ page }) => {
    await createRacePlan(page);
    await seedRun(page);
    const heading = page.getByRole('heading', { level: 1 });
    await tab(page, 'Activity').click();
    await page.getByRole('link', { name: 'Records' }).click();
    await page.getByRole('link', { name: /^Longest run/ }).click();
    await expect(heading).toHaveText('Split tempo');
    await expectStill(page);
    // Every page title and text on the way back, as one may show for only a frame
    await page.evaluate(() => {
      const seen = new Set<string>();
      Object.assign(window, { seen });
      new MutationObserver(() => {
        if (document.body.textContent.includes('no longer here')) seen.add('gone');
        seen.add(document.querySelector('h1')?.textContent ?? '');
      }).observe(document.body, { childList: true, subtree: true });
    });

    await page.getByRole('button', { name: 'Delete run' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();

    await expect(heading).toHaveText('Records');
    await expect(page).toHaveURL(/#\/records/);
    expect(
      await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]),
    ).toEqual(['Split tempo', 'Records']);
    await expectStill(page);
    await page.goBack();
    await expect(heading).toHaveText('Activity');
    await expect(page.getByText('No runs yet.')).toBeVisible();
  });
});
