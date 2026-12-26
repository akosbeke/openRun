import { readFileSync } from 'node:fs';
import { generatePlan } from '@plansays/engine';
import type { Locator, Page } from '@playwright/test';
import {
  backToPlan,
  createRacePlan,
  expectStill,
  openAllWeeks,
  pickWeek,
  runPanel,
  scrollY,
  storedPlan,
  tab,
  weekDays,
} from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';

const BENCHMARK = new URL('../../../packages/engine/fixtures/benchmark.json', import.meta.url);

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
// A workout's Back is an icon that says where it goes
const backTo = (page: Page, place: string) =>
  page.getByRole('link', { name: `Back to ${place}`, exact: true });
const ringOf = (control: Locator) => control.evaluate((el) => getComputedStyle(el).outlineStyle);
const hash = (page: Page) => new URL(page.url()).hash;

async function tabTo(page: Page, control: Locator, key = 'Tab') {
  const isThere = () => control.evaluate((el) => el === document.activeElement);
  for (let i = 0; i < 80 && !(await isThere()); i++) await page.keyboard.press(key);
  await expect(control).toBeFocused();
}

async function openWeek6Run(page: Page) {
  await tab(page, 'Plan').click();
  await expectStill(page);
  await pickWeek(page, 6);
  const row = weekDays(page).locator('a[href*="-run-"]').first();
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const before = await scrollY(page);
  expect(before).toBeGreaterThan(300);
  const href = await row.getAttribute('href');
  if (!href) throw new Error('The row has no link');
  await row.click();
  await expect(page).toHaveURL(/#\/workout\//);
  await expect(heading(page)).toBeVisible();
  return { before, href };
}

// From a workout, to the first day its session can move to
async function proposeMove(page: Page) {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: /^Move to another day/ }).click();
  await page
    .getByRole('dialog', { name: 'Move to another day' })
    .getByRole('listitem')
    .getByRole('button')
    .and(page.locator(':enabled'))
    .first()
    .click();
}

// Plan on the Monday of the plan's third week, with two weeks over
async function openPlanInWeek3(page: Page) {
  const monday = await page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('plansays.plan') ?? '{}');
    return plan.weeks[2].startDate as string;
  });
  await page.clock.setFixedTime(new Date(`${monday}T12:00:00`));
  await page.goto('about:blank');
  await page.goto('/#/plan');
  await expect(weekDays(page).first()).toBeVisible();
}

test.describe('navigation', () => {
  test('Back from a workout keeps the place in Plan and focuses its row', async ({ page }) => {
    await createRacePlan(page);
    const { before, href } = await openWeek6Run(page);
    await expect.poll(() => scrollY(page)).toBe(0);
    await expect(heading(page)).toBeFocused();
    await expectStill(page);

    await backTo(page, 'Plan').click();

    await expect(page).toHaveURL(/#\/plan/);
    await expect(page.locator(`main a[href="${href}"]`)).toBeFocused();
    await expectStill(page);
    expect(Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(1);
  });

  test('a tap on the current tab scrolls back to the top', async ({ page }) => {
    await createRacePlan(page);
    await tab(page, 'Plan').click();
    await expectStill(page);
    // The first week is short when the plan starts at the weekend
    await pickWeek(page, 2);
    await page.mouse.wheel(0, 1500);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(300);
    const there = hash(page);

    await tab(page, 'Plan').click();

    await expect.poll(() => scrollY(page)).toBe(0);
    expect(hash(page)).toBe(there);
  });

  test('the focus follows the page', async ({ page }) => {
    await createRacePlan(page);
    await expectStill(page);
    await runPanel(page).click();
    await expect(page).toHaveURL(/#\/workout\//);
    await expect(heading(page)).toBeFocused();
    await expect(heading(page)).toHaveCSS('outline-style', 'none');
    await expectStill(page);
    await backTo(page, 'Today').click();
    await expect(runPanel(page)).toBeFocused();
    await expectStill(page);

    const settings = page.getByRole('link', { name: 'Settings', exact: true });
    await settings.press('Enter');
    await expect(heading(page)).toHaveText('Settings');
    await expect(heading(page)).toBeFocused();
    await expectStill(page);
    await backTo(page, 'Today').press('Enter');
    await expect(settings).toBeFocused();
    await expectStill(page);

    await tab(page, 'Plan').press('Enter');
    await expect(heading(page)).toHaveText('Plan');
    await expect(tab(page, 'Plan')).toBeFocused();
  });

  test('Back shows a ring around what opened the page only after a key', async ({ page }) => {
    await createRacePlan(page);
    await expectStill(page);
    const panel = runPanel(page);
    for (const back of [
      () => backTo(page, 'Today').click(),
      // As a swipe from the edge of the screen, without an input of its own
      () => page.goBack(),
    ]) {
      await panel.click();
      await expect(heading(page)).toBeFocused();
      await expectStill(page);
      await back();
      await expect(panel).toBeFocused();
      expect(await ringOf(panel)).toBe('none');
      await expectStill(page);
    }

    // From the day before the panel, through the rest of the week
    await page.getByRole('group', { name: 'Week' }).locator('[aria-pressed="true"]').focus();
    await tabTo(page, panel);
    expect(await ringOf(panel)).toBe('solid');
    await page.keyboard.press('Enter');
    await expect(heading(page)).toBeFocused();
    expect(await ringOf(heading(page))).toBe('none');
    await expectStill(page);
    await tabTo(page, backTo(page, 'Today'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(panel).toBeFocused();
    expect(await ringOf(panel)).toBe('solid');
  });

  test('a closed sheet shows a ring around what opened it only after a key', async ({ page }) => {
    await createRacePlan(page);
    await tab(page, 'Plan').click();
    await expectStill(page);
    const more = page.getByRole('button', { name: 'More ways to adjust' });
    const sheet = page.getByRole('dialog');
    await more.click();
    await sheet.getByRole('button', { name: 'Dismiss' }).click();
    await expect(more).toBeFocused();
    expect(await ringOf(more)).toBe('none');

    await page.keyboard.press('Tab');
    await tabTo(page, more, 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(sheet).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    expect(await ringOf(more)).toBe('solid');

    // A key typed in a sheet, then a click that closes it
    await page.keyboard.press('Enter');
    await expect(sheet).toBeFocused();
    await page.keyboard.press('Tab');
    await sheet.getByRole('button', { name: 'Dismiss' }).click();
    await expect(more).toBeFocused();
    expect(await ringOf(more)).toBe('none');
  });

  test('browser Back also returns to the same place in Plan', async ({ page }) => {
    await createRacePlan(page);
    const { before } = await openWeek6Run(page);
    await page.goBack();
    await expect(page).toHaveURL(/#\/plan/);
    await expect.poll(async () => Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(5);
  });

  test('Back to an opened earlier week', async ({ page }) => {
    await createRacePlan(page);
    await openPlanInWeek3(page);
    await openAllWeeks(page);
    const earlier = page.getByRole('button', { name: '2 earlier weeks' });
    const shown = await weekDays(page).count();
    await earlier.click();
    await expect(weekDays(page)).toHaveCount(shown + 2);
    const row = weekDays(page).nth(1).locator('a[href*="-run-"]').last();
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(300);
    await row.click();
    await expect(page).toHaveURL(/#\/workout\//);
    await expectStill(page);

    await backTo(page, 'All weeks').click();

    await expect(page).toHaveURL(/#\/weeks/);
    await expect(earlier).toHaveAttribute('aria-expanded', 'true');
    await expect(row).toBeInViewport();
    await expect.poll(async () => Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(5);

    // Opened again, not gone back to
    await expectStill(page);
    await backToPlan(page);
    await openAllWeeks(page);
    await expect(earlier).toHaveAttribute('aria-expanded', 'false');
  });

  test('a week picked on Plan stays on the way back, and not after another tab', async ({
    page,
  }) => {
    await createRacePlan(page);
    await openPlanInWeek3(page);
    const shown = weekDays(page);
    // The number depends on the weekday of the test, as a plan can start with a week 0
    const current = (await shown.getAttribute('aria-label')) ?? '';
    expect(current).toMatch(/^Week [23] days$/);
    await pickWeek(page, 5);
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(shown).toHaveAccessibleName('Week 6 days');

    await shown.locator('a[href*="-run-"]').first().click();
    await expect(page).toHaveURL(/#\/workout\//);
    await expectStill(page);
    await backToPlan(page);
    await expect(shown).toHaveAccessibleName('Week 6 days');
    await openAllWeeks(page);
    await expect(shown.first()).toHaveAccessibleName(current);
    await backToPlan(page);
    await expect(shown).toHaveAccessibleName('Week 6 days');

    // Plan's own tab only scrolls
    await tab(page, 'Plan').click();
    await expect.poll(() => scrollY(page)).toBe(0);
    await expect(shown).toHaveAccessibleName('Week 6 days');

    await tab(page, 'Today').click();
    await tab(page, 'Plan').click();
    await expect(shown).toHaveAccessibleName(current);
  });

  test('a bar scrolls to its week only when the week is out of view', async ({ page }) => {
    // Short, so the week starts under the tab bar
    await page.setViewportSize({ width: 375, height: 560 });
    await createRacePlan(page);
    await tab(page, 'Plan').click();
    await expectStill(page);
    await pickWeek(page, 5);
    const title = page.getByRole('heading', { name: 'Week 5', exact: true });
    const line = page.getByText(/ · Build/);
    const bar = page.getByRole('navigation', { name: 'Main' });
    const room = async () => {
      const [under, top] = [await line.boundingBox(), await bar.boundingBox()];
      return under && top ? Math.round(top.y - under.y - under.height) : NaN;
    };
    await expect.poll(room).toBeGreaterThanOrEqual(0);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
    // No further than needed: the chart is still there for the next tap
    await expect.poll(room).toBeLessThan(30);
    await expect(title).toBeInViewport();

    // The smooth scroll has ended when the page stays where it is
    let before = NaN;
    await expect
      .poll(async () => {
        const last = before;
        before = await scrollY(page);
        return before === last;
      })
      .toBe(true);
    await pickWeek(page, 6);
    await page.waitForTimeout(300);
    expect(await scrollY(page)).toBe(before);
  });

  test('a bar shows the whole line under the title when it wraps', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.clock.setFixedTime(new Date('2026-11-24T12:00:00'));
    const request = JSON.parse(readFileSync(BENCHMARK, 'utf8'));
    await page.addInitScript(
      (items) => {
        for (const [key, value] of Object.entries(items))
          localStorage.setItem(key, JSON.stringify(value));
      },
      storedPlan(generatePlan(request)),
    );
    await page.goto('/#/plan');
    await expectStill(page);
    await pickWeek(page, 8);
    const line = page.getByText(/ · Cutback week/);
    expect((await line.boundingBox())?.height).toBeGreaterThan(30);
    const bar = page.getByRole('navigation', { name: 'Main' });
    const room = async () => {
      const [under, top] = [await line.boundingBox(), await bar.boundingBox()];
      return under && top ? Math.round(top.y - under.y - under.height) : NaN;
    };
    await expect.poll(room).toBeGreaterThanOrEqual(0);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect(await room()).toBeGreaterThanOrEqual(0);
  });

  test('a week button at the end of the plan is off and keeps the focus', async ({ page }) => {
    await createRacePlan(page);
    await tab(page, 'Plan').click();
    await expectStill(page);
    const bars = page.getByRole('group', { name: 'Weeks' }).getByRole('button');
    await bars.nth((await bars.count()) - 2).click();
    const next = page.getByRole('button', { name: 'Next week' });
    const opacity = () => next.evaluate((el) => getComputedStyle(el).opacity);
    expect(await opacity()).toBe('1');
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(next).toBeDisabled();
    expect(await opacity()).toBe('0.4');
    await page.keyboard.press('Enter');
    await expect(bars.last()).toHaveAttribute('aria-pressed', 'true');
    await expect(next).toBeFocused();
  });

  test('a workout opened from Today goes back to the same date', async ({ page }) => {
    await createRacePlan(page);
    const today = hash(page);
    await runPanel(page).click();
    await expect(page).toHaveURL(/#\/workout\//);
    await backTo(page, 'Today').click();
    await expect.poll(() => hash(page)).toBe(today);
  });

  test('a workout opened with nothing before it goes back to its day on Today', async ({
    page,
  }) => {
    await createRacePlan(page);
    const { href } = await openWeek6Run(page);
    const date = /\d{4}-\d{2}-\d{2}/.exec(href)?.[0];
    await page.goto('about:blank');
    await page.goto(`/${href}`);
    await expect(backTo(page, 'Today')).toBeVisible();
    const length = await page.evaluate(() => history.length);

    await backTo(page, 'Today').click();

    await expect.poll(() => hash(page)).toBe(`#/today?date=${date}`);
    expect(await page.evaluate(() => history.length)).toBe(length);
  });

  test('a page reloaded still goes back to where it was opened', async ({ page }) => {
    await createRacePlan(page);
    await openWeek6Run(page);
    await page.reload();
    await backTo(page, 'Plan').click();
    await expect(page).toHaveURL(/#\/plan/);
  });

  test('zones opened from a run goes back to the same place in the run', async ({ page }) => {
    await createRacePlan(page);
    await page.addInitScript((record) => {
      const { track, ...summary } = record;
      localStorage.setItem(`plansays.track.${record.id}`, JSON.stringify(track));
      localStorage.setItem(
        'plansays.runSummaries',
        JSON.stringify([{ ...summary, hasTrack: true, bests: [] }]),
      );
    }, run);
    await page.goto('about:blank');
    await page.goto('/#/activity');
    await page.getByRole('link', { name: /Split tempo/ }).click();
    const zones = page.getByRole('link', { name: 'Set your max heart rate' });
    await zones.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(300);
    await zones.click();
    await expect(page).toHaveURL(/#\/zones/);

    await backTo(page, 'Run').click();

    await expect(page).toHaveURL(/#\/run\//);
    await expect.poll(async () => Math.abs((await scrollY(page)) - before)).toBeLessThanOrEqual(5);
  });

  test('a double click on Back goes back one page', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('about:blank');
    await page.goto('/#/settings');
    await page.getByRole('link', { name: /^Heart rate zones/ }).click();
    await expect(heading(page)).toHaveText('Heart rate zones');
    await backTo(page, 'Settings').evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    });
    await expect(heading(page)).toHaveText('Settings');
    await expect(page).toHaveURL(/#\/settings/);
  });

  test('tabs leave no trail', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('about:blank');
    await page.goto('/#/today');
    const length = await page.evaluate(() => history.length);
    await tab(page, 'Plan').click();
    await expect(page).toHaveURL(/#\/plan/);
    await tab(page, 'Activity').click();
    await expect(page).toHaveURL(/#\/activity/);
    expect(await page.evaluate(() => history.length)).toBe(length);
    await page.goBack();
    await expect(page).toHaveURL('about:blank');
  });

  test('a moved session never leaves a dead page behind', async ({ page }) => {
    await createRacePlan(page);
    const { href } = await openWeek6Run(page);
    await proposeMove(page);
    await page
      .getByRole('dialog', { name: 'Proposed change' })
      .getByRole('button', { name: 'Apply' })
      .click();
    await expect.poll(() => hash(page)).not.toBe(href);
    await expect(page.getByText('not in the current plan')).toHaveCount(0);

    await backTo(page, 'Plan').click();

    await expect(page).toHaveURL(/#\/plan/);
    await expect(page.getByText('not in the current plan')).toHaveCount(0);
  });

  test('a moved session has the focus on its title', async ({ page }) => {
    await createRacePlan(page);
    const { href } = await openWeek6Run(page);
    await proposeMove(page);
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect.poll(() => hash(page)).not.toBe(href);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(heading(page)).toBeFocused();
  });

  test('Cancel in the preview of a move gives the focus back to More', async ({ page }) => {
    await createRacePlan(page);
    await openWeek6Run(page);
    await proposeMove(page);
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toBeFocused();
    await preview.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'More' })).toBeFocused();
  });

  test('a page that changes under the preview of a move has the focus on its title', async ({
    page,
  }) => {
    await createRacePlan(page);
    await openWeek6Run(page);
    await proposeMove(page);
    await expect(page.getByRole('dialog', { name: 'Proposed change' })).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/plan/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(heading(page)).toBeFocused();
  });

  test('a rest day opened from Plan has the focus on the title of Today', async ({ page }) => {
    await createRacePlan(page);
    await tab(page, 'Plan').click();
    await expect(tab(page, 'Plan')).toBeFocused();
    await expectStill(page);
    // The first week may have no rest day when the plan starts at the weekend
    await pickWeek(page, 2);
    await page.locator('main a[href^="#/today"]').first().click();
    await expect(page).toHaveURL(/#\/today/);
    await expect(heading(page)).toBeFocused();
  });

  test('each setup step has the focus on its question', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start a plan' }).click();
    await expect(heading(page)).toHaveText("What's next?");
    await expect(heading(page)).toBeFocused();
    await expectStill(page);
    await page.getByRole('button', { name: /^Build a base/ }).click();
    await page.getByRole('button', { name: 'Continue' }).press('Enter');
    await expect(heading(page)).toHaveText('How much, for how long?');
    await expect(heading(page)).toBeFocused();
    await expectStill(page);
    await page.getByRole('button', { name: /^12 weeks/ }).click();
    await page.getByRole('button', { name: 'Continue' }).press('Enter');
    await expect(heading(page)).toHaveText('How do you run now?');
    await expect(heading(page)).toBeFocused();
    await expectStill(page);
    await page.getByRole('button', { name: 'Back', exact: true }).press('Enter');
    await expect(heading(page)).toHaveText('How much, for how long?');
    await expect(heading(page)).toBeFocused();
  });

  test('after browser Forward, Back names the tab the page now follows', async ({ page }) => {
    await createRacePlan(page);
    await runPanel(page).click();
    await expect(page).toHaveURL(/#\/workout\//);
    await page.goBack();
    await expect(page).toHaveURL(/#\/today/);
    await tab(page, 'Plan').click();
    await expect(page).toHaveURL(/#\/plan/);
    await page.goForward();
    await expect(page).toHaveURL(/#\/workout\//);
    await backTo(page, 'Plan').click();
    await expect(page).toHaveURL(/#\/plan/);
  });

  test('the first open stays on Today without adding an entry', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Start a plan' })).toBeVisible();
    await expect(page).not.toHaveURL(/#\/setup/);
    expect(await page.evaluate(() => history.state)).toEqual({ index: 0 });
  });

  test('heart rate zones opened from Settings goes back to Settings', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');
    await page.getByRole('link', { name: /^Heart rate zones/ }).click();
    await backTo(page, 'Settings').click();
    await expect(heading(page)).toHaveText('Settings');
  });
});
