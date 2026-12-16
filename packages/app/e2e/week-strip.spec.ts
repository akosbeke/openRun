import { expect, test } from '@playwright/test';
import type { CDPSession, Page } from '@playwright/test';
import { createRacePlan } from './helpers';

test.use({ hasTouch: true, isMobile: true });

const week = (page: Page) => page.getByRole('group', { name: 'Week' });
const shownDate = (page: Page) => new URL(page.url()).hash.split('date=')[1] ?? '';
const historyLength = (page: Page) => page.evaluate(() => history.length);
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// A finger on the week that moves by dx and dy
async function drag(page: Page, cdp: CDPSession, dx: number, dy: number) {
  const box = await week(page).boundingBox();
  if (!box) throw new Error('The week is not on screen');
  const x = box.x + box.width / 2 - dx / 2;
  const y = box.y + box.height / 2;
  const STEPS = 10;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= STEPS; i++) {
    const at = { x: x + (dx * i) / STEPS, y: y + (dy * i) / STEPS };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

// Long enough for a second, unwanted page change to show
const SETTLED_MS = 600;

test.describe('the week on Today', () => {
  for (const width of [375, 402]) {
    test(`a swipe goes one week at a time at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await createRacePlan(page);
      const cdp = await page.context().newCDPSession(page);
      const first = shownDate(page);
      const entries = await historyLength(page);

      const swipe = async (dx: number, weeks: number) => {
        await drag(page, cdp, dx, 0);
        await expect.poll(() => shownDate(page)).toBe(addDays(first, 7 * weeks));
        await page.waitForTimeout(SETTLED_MS);
        expect(shownDate(page)).toBe(addDays(first, 7 * weeks));
        await expect(week(page).locator('[aria-pressed="true"]')).toBeInViewport({ ratio: 1 });
      };
      await swipe(-250, 1);
      await swipe(-250, 2);
      await swipe(250, 1);
      await swipe(250, 0);

      expect(await historyLength(page)).toBe(entries);
      expect(await scrollY(page)).toBe(0);
    });
  }

  test('a vertical drag on the week scrolls the page and keeps the date', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 500 });
    await createRacePlan(page);
    const cdp = await page.context().newCDPSession(page);
    const date = shownDate(page);

    await drag(page, cdp, 0, -120);

    await expect.poll(() => scrollY(page)).toBeGreaterThan(50);
    await page.waitForTimeout(SETTLED_MS);
    expect(shownDate(page)).toBe(date);
  });

  test('a turned or resized screen keeps the week', async ({ page }) => {
    await createRacePlan(page);
    const date = shownDate(page);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.waitForTimeout(SETTLED_MS);
    await page.setViewportSize({ width: 430, height: 800 });
    await page.waitForTimeout(SETTLED_MS);
    expect(shownDate(page)).toBe(date);
    await expect(week(page).locator('[aria-pressed="true"]')).toBeInViewport({ ratio: 1 });
  });

  test('the arrow keys move the focus with the day, across weeks', async ({ page }) => {
    await createRacePlan(page);
    const date = shownDate(page);
    await week(page).locator('[aria-pressed="true"]').focus();
    for (let i = 1; i <= 8; i++) {
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => shownDate(page)).toBe(addDays(date, i));
      await expect(week(page).locator('[aria-pressed="true"]')).toBeFocused();
    }
  });

  for (const width of [375, 402, 430]) {
    test(`days stay 44 px wide with a mouse at ${width} px`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width, height: 800 },
        hasTouch: false,
        isMobile: false,
      });
      const page = await context.newPage();
      await createRacePlan(page);
      const box = await week(page).getByRole('button').first().boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      await context.close();
    });
  }
});
