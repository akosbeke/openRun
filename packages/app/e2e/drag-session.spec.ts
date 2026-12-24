import { readFileSync } from 'node:fs';
import { generatePlan } from '@plansays/engine';
import type { Locator, Page } from '@playwright/test';
import { dragFinger, expectStill, frames, scrollY, storedPlan } from './helpers';
import { expect, test } from './test';
import { setTextSize } from './textFit';

// Week 3 of the plan: Mon long, Tue easy, Wed upper body, Thu tempo and legs, Sat easy
const [MONDAY, TODAY, WEDNESDAY, FRIDAY] = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-11'];
const HOLD_MS = 500;

const plan = generatePlan(
  JSON.parse(
    readFileSync(
      new URL('../../../packages/engine/fixtures/benchmark.json', import.meta.url),
      'utf8',
    ),
  ),
);

// With both days of the move ahead: Monday's long run goes to the Sunday before
const [FRIDAY_BEFORE, SUNDAY] = ['2026-12-04', '2026-12-06'];

const week = (page: Page, index = 3) => page.getByRole('list', { name: `Week ${index} days` });
const rows = (page: Page, day: string) => page.locator(`[data-day="${day}"]`);
const preview = (page: Page) => page.getByRole('dialog', { name: 'Proposed change' });

async function openPlan(page: Page, today = TODAY) {
  await page.clock.setFixedTime(new Date(`${today}T12:00:00`));
  await page.addInitScript((items) => {
    if (localStorage.getItem('openrun.plan') !== null) return;
    for (const [key, value] of Object.entries(items))
      localStorage.setItem(key, JSON.stringify(value));
  }, storedPlan(plan));
  await page.goto('/#/plan');
  await expect(week(page)).toBeVisible();
  await expectStill(page);
  await week(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
}

// Where the weeks of the move meet, in the middle of the window
async function openBeforeMonday(page: Page) {
  await openPlan(page, FRIDAY_BEFORE);
  await rows(page, MONDAY).evaluate((el) => el.scrollIntoView({ block: 'center' }));
}

async function middle(row: Locator) {
  const box = await row.boundingBox();
  if (!box) throw new Error('The row is not on the page');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function expectJoined(page: Page) {
  await expect(preview(page)).toContainText('Move Easy run to Wednesday');
  await preview(page).getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(rows(page, TODAY)).toHaveText(/Rest/);
  await expect(rows(page, WEDNESDAY)).toHaveText([/Easy run/, /Strength/]);
}

async function expectAcrossWeeks(page: Page) {
  await expect(preview(page)).toContainText('Move Long run to Sun 6 Dec');
  await expect(preview(page).locator('.preview-totals')).toHaveText(
    /Week 2: from [\d.]+ to [\d.]+\skm.*Week 3: from [\d.]+ to [\d.]+\skm/,
  );
  await preview(page).getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(week(page, 2).locator(`[data-day="${SUNDAY}"]`)).toHaveText(/Long run/);
  await expect(rows(page, MONDAY)).toHaveText(/Rest/);
  await page.getByRole('region', { name: 'History' }).getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page, SUNDAY)).toHaveText(/Rest/);
  await expect(week(page).locator(`[data-day="${MONDAY}"]`)).toHaveText(/Long run/);
}

// Whether the lifted row is the topmost at a point of the window
const isLiftedAt = (page: Page, point: { x: number; y: number }) =>
  page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-lifted]') !== null,
    point,
  );

for (const { name, width, height } of [
  { name: 'a phone', width: 390, height: 844 },
  { name: 'a wide screen', width: 1280, height: 800 },
]) {
  test(`a mouse drags Monday's run to the Sunday before on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openBeforeMonday(page);
    const from = await middle(rows(page, MONDAY));
    const to = await middle(rows(page, SUNDAY));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await expect(rows(page, SUNDAY)).toHaveAttribute('data-drop', 'over');
    await expect(rows(page, '2026-12-03').first()).toHaveAttribute('data-drop', 'off');
    await expect(rows(page, '2026-12-21').first()).toHaveAttribute('data-drop', 'off');
    // Above the panel of the other week
    expect(await isLiftedAt(page, to)).toBe(true);
    await page.mouse.up();
    await expect(page).toHaveURL(/#\/plan/);
    await expectAcrossWeeks(page);
  });

  test(`a mouse drags a run onto a strength day on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openPlan(page);
    const from = await middle(rows(page, TODAY));
    const to = await middle(rows(page, WEDNESDAY));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await expect(rows(page, WEDNESDAY)).toHaveAttribute('data-drop', 'over');
    await expect(rows(page, MONDAY)).toHaveAttribute('data-drop', 'off');
    await page.mouse.up();
    // The workout did not open
    await expect(page).toHaveURL(/#\/plan/);
    await expectJoined(page);
  });
}

test('a drop between two weeks opens nothing', async ({ page }) => {
  await openBeforeMonday(page);
  const from = await middle(rows(page, MONDAY));
  const title = await middle(page.getByRole('heading', { name: 'Week 3', exact: true }));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, title.y, { steps: 6 });
  await expect(page.locator('[data-lifted]')).toBeVisible();
  await expect(page.locator('[data-drop="over"]')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('[data-lifted]')).toHaveCount(0);
  await frames(page);
  await expect(preview(page)).toBeHidden();
  await expect(page).toHaveURL(/#\/plan/);
});

// The distance from the bar on top of the sheet to a week's title
const belowBar = (sheet: Locator, title: string) =>
  sheet.evaluate((el, name) => {
    const heading = [...el.querySelectorAll('h3')].find((h) => h.textContent === name);
    const bar = el.querySelector('.sheet-grabber');
    if (!heading || !bar) throw new Error(`No ${name} in the sheet`);
    const text = document.createRange();
    text.selectNodeContents(heading);
    return text.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
  }, title);

async function openMoveSheet(page: Page, id: string, rootPx: number) {
  await page.goto(`/#/workout/${id}`);
  await expectStill(page);
  await setTextSize(page, rootPx);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: /^Move to another day/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Move to another day' });
  await expect(sheet).toBeFocused();
  await frames(page);
  return sheet;
}

for (const rootPx of [16, 32]) {
  test(`the days to move to open at the week of the session, with a root size of ${rootPx} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPlan(page, FRIDAY_BEFORE);
    const sheet = await openMoveSheet(page, '2026-12-08-run-1', rootPx);
    const gap = await belowBar(sheet, 'Week 3');
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(40);
    // The week before is above it
    await sheet.getByRole('button', { name: /^Friday 4 Dec/ }).scrollIntoViewIfNeeded();
    await expect(sheet.getByRole('button', { name: /^Friday 4 Dec/ })).toBeInViewport();
  });
}

test('the days to move to open at the top without a week before', async ({ page }) => {
  await openPlan(page);
  const sheet = await openMoveSheet(page, '2026-12-08-run-1', 16);
  await expect(sheet.getByRole('heading', { level: 3 })).toHaveText(['Week 3', 'Week 4']);
  expect(await sheet.evaluate((el) => el.scrollTop)).toBe(0);
});

test('the menu moves a run to the week before by keyboard, and the page follows', async ({
  page,
}) => {
  await openPlan(page, FRIDAY_BEFORE);
  await rows(page, MONDAY).getByRole('link').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Mon 7 Dec 2026')).toBeVisible();
  await expectStill(page);
  await page.getByRole('button', { name: 'More' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Move to another day/ }).focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Move to another day' });
  await expect(sheet.getByRole('heading', { level: 3 })).toHaveText(['Week 2', 'Week 3', 'Week 4']);
  // The bar on top, then Friday, Saturday and Sunday of week 2
  await expect(sheet).toBeFocused();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(sheet.getByRole('button', { name: /^Sunday 6 Dec/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(preview(page)).toContainText('Move Long run to Sun 6 Dec');
  await preview(page).getByRole('button', { name: 'Apply' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sun 6 Dec 2026')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Long run/);
});

test('a drop on a past day changes nothing, and a click still opens the workout', async ({
  page,
}) => {
  await openPlan(page);
  const from = await middle(rows(page, TODAY));
  const to = await middle(rows(page, MONDAY));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await frames(page);
  await expect(preview(page)).toBeHidden();
  await expect(page).toHaveURL(/#\/plan/);
  await rows(page, TODAY).getByRole('link').click();
  await expect(page).toHaveURL(/#\/workout\//);
});

test.describe('by touch', () => {
  test.use({ hasTouch: true, isMobile: true });

  // Holds the row of a day and moves it over another; gives what lets it go
  async function holdOver(page: Page, fromDay: string, toDay: string) {
    const cdp = await page.context().newCDPSession(page);
    const from = await middle(rows(page, fromDay));
    const to = await middle(rows(page, toDay));
    const before = await scrollY(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    await send('touchStart', from);
    await expect(rows(page, fromDay)).toHaveAttribute('data-lifted');
    for (let i = 1; i <= 6; i++) {
      await send('touchMove', { x: from.x, y: from.y + ((to.y - from.y) * i) / 6 });
    }
    await expect(rows(page, toDay)).toHaveAttribute('data-drop', 'over');
    expect(await scrollY(page)).toBe(before);
    return () => send('touchEnd');
  }

  test('a held run follows the finger, and the page stays', async ({ page }) => {
    await openPlan(page);
    const letGo = await holdOver(page, TODAY, WEDNESDAY);
    await letGo();
    await expectJoined(page);
  });

  test("a finger drags Monday's run to the Sunday before", async ({ page }) => {
    await openBeforeMonday(page);
    const letGo = await holdOver(page, MONDAY, SUNDAY);
    await letGo();
    await expectAcrossWeeks(page);
  });

  test('a finger that moves at once scrolls the page', async ({ page }) => {
    await openPlan(page);
    const cdp = await page.context().newCDPSession(page);
    const from = await middle(rows(page, FRIDAY));
    const before = await scrollY(page);
    await dragFinger(cdp, await middle(rows(page, TODAY)), { dy: -150 }, async () => {
      await page.waitForTimeout(HOLD_MS);
      await expect(week(page).locator('[data-lifted]')).toHaveCount(0);
    });
    expect(await scrollY(page)).toBeGreaterThan(before);
    expect((await middle(rows(page, FRIDAY))).y).toBeLessThan(from.y);
    await expect(preview(page)).toBeHidden();
  });
});
