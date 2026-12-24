import { readFileSync } from 'node:fs';
import { generatePlan } from '@plansays/engine';
import type { Locator, Page } from '@playwright/test';
import { dragFinger, expectStill, frames, scrollY, storedPlan } from './helpers';
import { expect, test } from './test';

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

const week = (page: Page) => page.getByRole('list', { name: 'Week 3 days' });
const rows = (page: Page, day: string) => week(page).locator(`[data-day="${day}"]`);
const preview = (page: Page) => page.getByRole('dialog', { name: 'Proposed change' });

async function openPlan(page: Page) {
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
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

for (const { name, width, height } of [
  { name: 'a phone', width: 390, height: 844 },
  { name: 'a wide screen', width: 1280, height: 800 },
]) {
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

  test('a held run follows the finger, and the page stays', async ({ page }) => {
    await openPlan(page);
    const cdp = await page.context().newCDPSession(page);
    const from = await middle(rows(page, TODAY));
    const to = await middle(rows(page, WEDNESDAY));
    const before = await scrollY(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    await send('touchStart', from);
    await expect(week(page).locator('[data-lifted]')).toBeVisible();
    for (let i = 1; i <= 6; i++) {
      await send('touchMove', { x: from.x, y: from.y + ((to.y - from.y) * i) / 6 });
    }
    await expect(rows(page, WEDNESDAY)).toHaveAttribute('data-drop', 'over');
    expect(await scrollY(page)).toBe(before);
    await send('touchEnd');
    await expectJoined(page);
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
