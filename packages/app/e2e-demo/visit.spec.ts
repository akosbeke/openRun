import type { Locator, Page } from '@playwright/test';
import {
  backToPlan,
  cont,
  createPlan,
  expectLastChange,
  expectStep,
  expectStill,
  expectToday,
  openAllWeeks,
  openFromPlan,
  runPanel,
  start,
  strengthOff,
  style,
  tab,
  undoOnlyChange,
  week,
  weekDays,
  you,
} from '../e2e/helpers';
import { demoGroup, marker, note, openExample, readExample, startPlan } from './helpers';
import { TOMORROW, expect, setDay, test } from './test';

async function startOwn(page: Page) {
  await page.getByRole('button', { name: 'Start with your own plan' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start my own plan' }).click();
  await expectStep(page, 'kind');
}

async function reset(page: Page, warning: string) {
  await demoGroup(page).getByRole('button', { name: 'Reset the example' }).click();
  await expect(page.getByRole('dialog')).toContainText(warning);
  await page.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page).toHaveURL(/#\/today$/);
  await expect(note(page)).toBeVisible();
  await expect(runPanel(page)).toBeVisible();
}

async function middle(row: Locator) {
  const box = await row.boundingBox();
  if (!box) throw new Error('The row is not on the page');
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
}

test.describe('the first visit', () => {
  test('opens Today in the middle of the example, with an open run', async ({ page }) => {
    await openExample(page);
    await expect(note(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log run' })).toBeVisible();
    await tab(page, 'Plan').click();
    await expect(page.getByRole('heading', { name: 'Week 6', exact: true })).toBeVisible();
  });

  test('the next sessions have a start time', async ({ page }) => {
    await openExample(page);
    await page.goto('/#/today?date=2026-12-25');
    await expect(page.getByText(/ · 06:30$/)).toBeVisible();
    await expect(page.getByText(/ · 18:00$/)).toBeVisible();
  });

  test('Plan leads to every week, the plans and the paces, and a change can be undone', async ({
    page,
  }) => {
    await openExample(page);
    await tab(page, 'Plan').click();
    await expect(weekDays(page)).toHaveAccessibleName('Week 6 days');
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(weekDays(page)).toHaveAccessibleName('Week 7 days');

    await openAllWeeks(page);
    await expect(page.getByRole('list', { name: 'Week 10 days' })).toBeVisible();
    await backToPlan(page);
    await expect(weekDays(page)).toHaveAccessibleName('Week 7 days');
    await openFromPlan(page, 'Your plans');
    await expect(page.getByRole('link', { name: /Week 6 of 10$/ })).toBeVisible();
    await backToPlan(page);
    await openFromPlan(page, 'Paces and zones');
    await expect(page.getByRole('region', { name: 'Pace zones' })).toBeVisible();
    await backToPlan(page);

    await expect(page.locator('a[href*="#/changes"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Not feeling 100%' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Preview change' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expectLastChange(page, /^Not feeling 100%/);
    await undoOnlyChange(page);
    await expect(page.locator('a[href*="#/changes"]')).toHaveCount(0);
  });

  test('Plan offers a new plan, and Settings not the developer view', async ({ page }) => {
    await openExample(page);
    await tab(page, 'Plan').click();
    await expect(page.getByRole('button', { name: 'New plan' })).toBeVisible();
    await page.goto('/#/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.locator('a[href*="#/settings/developer"]')).toHaveCount(0);
    // Its address opens the first page
    await page.goto('/#/settings/developer');
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  });

  test('a recorded run has its reps, splits and heart rate chart', async ({ page }) => {
    await openExample(page);
    await tab(page, 'Activity').click();
    await page.getByRole('link', { name: /200\sm reps/ }).click();
    await expect(page.getByRole('region', { name: 'Plan vs actual' })).toContainText('Rep 1');
    // Below the row of headings
    await expect(
      page.getByRole('region', { name: 'Splits' }).getByRole('row').nth(1),
    ).toBeVisible();
    await expect(page.getByRole('img', { name: /^Heart rate over distance/ })).toBeVisible();
    const points = await page.locator('.hr-chart-line').getAttribute('points');
    expect(points?.split(' ').length).toBeGreaterThan(50);
  });

  test.describe('from a region with miles', () => {
    test.use({ locale: 'en-US' });

    test('shows the example in miles', async ({ page }) => {
      await openExample(page);
      await expect(runPanel(page)).toContainText('/mi');
      await expect(runPanel(page)).not.toContainText('km');
    });
  });
});

test.describe('the note and the Demo group', () => {
  test('Hide lasts, and Settings still has the actions', async ({ page }) => {
    await openExample(page);
    await note(page).getByRole('button', { name: 'Hide' }).click();
    await expect(note(page)).toHaveCount(0);
    await page.reload();
    await expect(runPanel(page)).toBeVisible();
    await expect(note(page)).toHaveCount(0);

    await page.goto('/#/settings');
    await expect(demoGroup(page)).toContainText("You're looking at an example runner.");
    await reset(page, 'The example runner starts fresh.');
  });

  test('an own plan replaces the example until it is reset', async ({ page }) => {
    await openExample(page);
    await startOwn(page);
    // Before the plan is made there is none
    await page.goto('/#/settings');
    await expect(demoGroup(page)).toContainText('What you enter stays in this browser');
    await expect(
      demoGroup(page).getByRole('button', { name: 'Start with your own plan' }),
    ).toHaveCount(0);

    await page.goto('/#/setup/kind');
    await page.getByRole('button', { name: /^Start running/ }).click();
    await cont(page);
    await you(page);
    await week(page);
    await page.getByRole('button', { name: /^Not yet/ }).click();
    await cont(page);
    await start(page);
    await strengthOff(page);
    await style(page);
    await createPlan(page);
    await expectToday(page);
    await expect(note(page)).toHaveCount(0);

    // Not made again by a later launch
    await setDay(page, TOMORROW);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(note(page)).toHaveCount(0);
    await page.goto('/#/settings');
    await expect(demoGroup(page)).toContainText('Your plan is only in this browser.');
    await reset(page, 'Your plan and everything you entered are deleted');
  });

  test('without a plan a reset says that what was entered goes', async ({ page }) => {
    await openExample(page);
    await startOwn(page);
    await page.goto('/#/settings');
    await reset(page, 'Anything you entered is deleted');
  });

  test('after Delete all data the app stays empty', async ({ page }) => {
    await openExample(page);
    await page.goto('/#/settings/data');
    await page.getByRole('button', { name: 'Delete my data' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click();
    await expect(startPlan(page)).toBeVisible();
    await setDay(page, TOMORROW);
    await page.reload();
    await expect(startPlan(page)).toBeVisible();
    await expect(note(page)).toHaveCount(0);
  });
});

test.describe('the next visit', () => {
  test('on a later day makes an untouched example again', async ({ page }) => {
    await openExample(page);
    await setDay(page, TOMORROW);
    await page.reload();
    // The first example has a rest day here
    await expect(runPanel(page)).toBeVisible();
    expect((await marker(page)).day).toBe(TOMORROW);
  });

  test('on a later day keeps an example with a logged run', async ({ page }) => {
    await openExample(page);
    const { todayRun } = await readExample(page);
    await page.getByRole('button', { name: 'Log run' }).click();
    const sheet = page.getByRole('dialog', { name: 'Log run' });
    await sheet.getByRole('group', { name: 'Effort' }).getByRole('button', { name: '4' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();

    await setDay(page, TOMORROW);
    await page.reload();
    await expect(note(page)).toBeVisible();
    await expect(runPanel(page)).toHaveCount(0);
    await page.goto(`/#/workout/${todayRun}`);
    await expect(page.getByText(/^Done · .*effort 4$/)).toBeVisible();
  });

  test('on a later day keeps an example with a run moved to the treadmill', async ({ page }) => {
    await openExample(page);
    const { todayRun } = await readExample(page);
    await runPanel(page).click();
    const treadmill = page.getByRole('button', { name: 'Treadmill' });
    await treadmill.click();
    await expect(treadmill).toHaveAttribute('aria-pressed', 'true');

    await setDay(page, TOMORROW);
    await page.goto('about:blank');
    await page.goto(`/#/workout/${todayRun}`);
    await expect(treadmill).toHaveAttribute('aria-pressed', 'true');
  });

  test('after a new build makes an untouched example again', async ({ page }) => {
    await openExample(page);
    const made = await marker(page);
    // The commit that the host builds from
    expect(made.build).toBe('e2e-build');
    await page.evaluate(
      (older) => localStorage.setItem('plansays-demo', older),
      JSON.stringify({ ...made, build: 'older' }),
    );
    await page.reload();
    await expect(runPanel(page)).toBeVisible();
    expect(await marker(page)).toEqual(made);
  });

  // The app was called openRun up to version 1.0.1
  test('on a later day makes an untouched example of version 1.0.1 again', async ({ page }) => {
    await openExample(page);
    const made = await marker(page);
    await page.evaluate(() => {
      for (const [key, value] of Object.entries(localStorage)) {
        localStorage.removeItem(key);
        localStorage.setItem(key.replace('plansays', 'openrun'), value);
      }
    });
    await setDay(page, TOMORROW);
    await page.reload();
    await expect(runPanel(page)).toBeVisible();
    expect((await marker(page)).day).not.toBe(made.day);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    expect(keys.filter((key) => key.startsWith('openrun'))).toEqual([]);
  });

  test('can drag a session to another day', async ({ page }) => {
    await openExample(page);
    await page.goto('/#/plan');
    await expectStill(page);
    const session = page.locator('[data-drag-id]').first();
    await session.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const week = page.locator('.plan-week-days:has([data-drag-id])').first();
    const day = await session.getAttribute('data-day');
    const [x, y] = await middle(session);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 10);
    const free = week.locator(`[data-day]:not([data-drop="off"], [data-day="${day}"])`).first();
    await page.mouse.move(...(await middle(free)), { steps: 4 });
    await page.mouse.up();
    await expect(page.getByRole('dialog', { name: 'Proposed change' })).toBeVisible();
  });

  test("can drag Monday's run to the Sunday before", async ({ page }) => {
    await openExample(page);
    await page.goto('/#/weeks');
    await expectStill(page);
    const monday = page.locator('[data-day="2026-12-28"]');
    await monday.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const [x, y] = await middle(monday);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 10);
    await page.mouse.move(...(await middle(page.locator('[data-day="2026-12-27"]'))), { steps: 4 });
    await page.mouse.up();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText('to Sun 27 Dec');
    await expect(preview).toContainText(/Week 6: from [\d.]+ to [\d.]+\skm/);
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(
      page.getByRole('list', { name: 'Week 6 days' }).locator('[data-day="2026-12-27"]'),
    ).not.toHaveText(/Rest/);
  });
});
