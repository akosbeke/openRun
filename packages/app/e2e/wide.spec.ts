import type { Locator } from '@playwright/test';
import {
  createRacePlan,
  expectNoSidewaysScroll,
  expectStill,
  runPanel,
  scrollY,
  tab,
  weekDays,
} from './helpers';
import { expect, test } from './test';

test.describe('a wide window', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test.beforeEach(({ page }) => createRacePlan(page));

  test('has the tabs at the side of every page, and none marked on a workout', async ({ page }) => {
    await expect(tab(page, 'Today')).toHaveAttribute('aria-current', 'page');
    await tab(page, 'Plan').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
    await page.getByRole('main').locator('a[href*="-run-"]').first().click();
    await expect(page).toHaveURL(/#\/workout\//);
    for (const name of ['Today', 'Plan', 'Activity'])
      await expect(tab(page, name)).not.toHaveAttribute('aria-current');
    await tab(page, 'Activity').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  });

  test('has the chart and the ways to adjust beside the week, the rows and New plan', async ({
    page,
  }) => {
    await tab(page, 'Plan').click();
    await expectStill(page);
    const main = page.getByRole('main');
    const boxes = async (...parts: Locator[]) =>
      Promise.all(
        parts.map(async (part) => {
          const box = await part.boundingBox();
          if (!box) throw new Error(`Not on Plan: ${part}`);
          return box;
        }),
      );
    const left = await boxes(
      main.getByRole('group', { name: 'Weeks' }),
      main.getByRole('button', { name: 'More ways to adjust' }),
    );
    const right = await boxes(
      weekDays(page),
      main.getByRole('link', { name: 'All weeks', exact: true }),
      main.getByRole('link', { name: /^Paces and zones / }),
      main.getByRole('button', { name: 'New plan' }),
    );
    const edge = Math.max(...left.map((b) => b.x + b.width));
    for (const { x } of right) expect(x).toBeGreaterThan(edge);
    expect(await scrollY(page)).toBe(0);
    await expectNoSidewaysScroll(page);
  });

  for (const path of ['weeks', 'plans', 'paces', 'changes'])
    test(`has one column on ${path}`, async ({ page }) => {
      await page.goto(`/#/${path}`);
      await expect(page.getByRole('link', { name: /^Back to / })).toBeVisible();
      await expectStill(page);
      const main = await page.getByRole('main').boundingBox();
      expect(main?.width).toBe(560);
      await expectNoSidewaysScroll(page);
    });

  test('opens a sheet in the middle', async ({ page }) => {
    await tab(page, 'Plan').click();
    await page.getByRole('button', { name: 'More ways to adjust' }).click();
    const sheet = page.getByRole('dialog');
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box && Math.abs(box.y + box.height / 2 - 400) < 2 && box.x + box.width / 2;
      })
      .toBe(640);
  });

  test('shows every day of the week at the same width', async ({ page }) => {
    // The plan can start in the middle of this one
    const url = page.url();
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page).not.toHaveURL(url);
    const days = page.getByRole('group', { name: 'Week' }).getByRole('button');
    const widths = new Set<number | undefined>();
    for (const day of await days.all()) {
      await day.click();
      await expect(day).toHaveAttribute('aria-pressed', 'true');
      widths.add((await page.locator('.column').first().boundingBox())?.width);
    }
    expect([...widths]).toEqual([455]);
  });

  test('has no scrollbar on a short step of setup', async ({ page }) => {
    await page.goto('/#/setup/kind');
    await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
    const { high, shown } = await page.evaluate(() => ({
      high: document.documentElement.scrollHeight,
      shown: window.innerHeight,
    }));
    expect(high).toBe(shown);
  });

  test('is not for a phone on its side', async ({ page }) => {
    await page.setViewportSize({ width: 932, height: 430 });
    await runPanel(page).click();
    await expect(page).toHaveURL(/#\/workout\//);
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  });

  test('becomes the phone layout when it gets narrow', async ({ page }) => {
    await runPanel(page).click();
    await expect(tab(page, 'Today')).toBeVisible();
    await page.setViewportSize({ width: 800, height: 800 });
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  });
});
