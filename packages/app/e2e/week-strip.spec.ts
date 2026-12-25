import type { CDPSession, Page } from '@playwright/test';
import { createRacePlan, dragFinger, scrollY } from './helpers';
import { expect, skipSplash, test } from './test';

test.use({ hasTouch: true, isMobile: true });

const week = (page: Page) => page.getByRole('group', { name: 'Week' });
const shownDate = (page: Page) => new URL(page.url()).hash.split('date=')[1] ?? '';
const historyLength = (page: Page) => page.evaluate(() => history.length);

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// A finger on the week that moves by dx and dy
async function drag(page: Page, cdp: CDPSession, dx: number, dy: number) {
  const box = await week(page).boundingBox();
  if (!box) throw new Error('The week is not on screen');
  const from = { x: box.x + box.width / 2 - dx / 2, y: box.y + box.height / 2 };
  await dragFinger(cdp, from, { dx, dy });
}

// Longer than the pause the week takes for the end of a swipe, so an unwanted page change would show
const QUIET_MS = 300;

// Until the week stands on its middle page and nothing has scrolled for a while
const settled = (page: Page) =>
  page.evaluate(async (quietMs) => {
    const strip = document.querySelector('.week-pages');
    if (!strip) throw new Error('The week is not on screen');
    let last = performance.now();
    const onScroll = () => (last = performance.now());
    window.addEventListener('scroll', onScroll, { capture: true });
    while (performance.now() - last < quietMs) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (Math.abs(strip.scrollLeft - strip.clientWidth) > 1) last = performance.now();
    }
    window.removeEventListener('scroll', onScroll, { capture: true });
  }, QUIET_MS);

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
        await settled(page);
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
    await settled(page);
    expect(shownDate(page)).toBe(date);
  });

  test('a turned or resized screen keeps the week', async ({ page }) => {
    await createRacePlan(page);
    const date = shownDate(page);
    for (const width of [320, 430]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      await settled(page);
    }
    expect(shownDate(page)).toBe(date);
    await expect(week(page).locator('[aria-pressed="true"]')).toBeInViewport({ ratio: 1 });
  });

  test('a much narrower or wider window keeps the day', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 900, height: 800 },
      hasTouch: false,
      isMobile: false,
    });
    await skipSplash(context);
    const page = await context.newPage();
    await createRacePlan(page);
    const date = shownDate(page);
    for (const width of [390, 900, 640, 320, 1200, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await settled(page);
      expect(shownDate(page), `at ${width} px`).toBe(date);
    }
    await expect(week(page).locator('[aria-pressed="true"]')).toBeInViewport({ ratio: 1 });
    await context.close();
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
      await skipSplash(context);
      const page = await context.newPage();
      await createRacePlan(page);
      const box = await week(page).getByRole('button').first().boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      await context.close();
    });
  }
});
