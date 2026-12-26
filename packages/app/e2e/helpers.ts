import { isDeepStrictEqual } from 'node:util';
import { checkRunRecord, summarize } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import { expect } from '@playwright/test';
import type { CDPSession, Locator, Page } from '@playwright/test';
import run from '../src/test/fixtures/run.json' with { type: 'json' };

// Local calendar date, n days from today, as the YYYY-MM-DD a date input takes
export function isoDaysFromToday(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// A page that still moves in takes no taps, and Playwright scrolls it to look for a way to click
export async function expectStill(page: Page) {
  await expect.poll(() => page.evaluate(() => document.activeViewTransition)).toBeNull();
}

// Until the page has drawn some more frames, so what the last input set off is on screen
export const frames = (page: Page, count = 2) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  }, count);

// A plan just started, as the app stores it, and the format it is stored in
export const storedPlan = (plan: Plan, history: readonly unknown[] = []) => ({
  'plansays.format': 7,
  'plansays.plan': {
    version: 3,
    plan,
    history,
    currentId: 'e2e',
    fallback: false,
    goalDismissed: false,
  },
});

const DRAG_STEPS = 12;
const FRAME_S = 0.016;

// A finger that moves by dx and dy, a frame per step, and rests for restS before it lifts. The
// times are sent with the touches, so a slow machine gives the same speed
export async function dragFinger(
  cdp: CDPSession,
  from: { x: number; y: number },
  { dx = 0, dy = 0, restS = FRAME_S }: { dx?: number; dy?: number; restS?: number },
  whileHeld = async () => {},
) {
  let timestamp = Date.now() / 1000;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [], timestamp });
  await send('touchStart', from);
  for (let i = 1; i <= DRAG_STEPS; i++) {
    timestamp += FRAME_S;
    await send('touchMove', {
      x: from.x + (dx * i) / DRAG_STEPS,
      y: from.y + (dy * i) / DRAG_STEPS,
    });
  }
  await whileHeld();
  timestamp += restS;
  await send('touchEnd');
}

export const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });

// The days of each week on the page
export const weekDays = (page: Page) => page.getByRole('list', { name: /^Week \d+ days$/ });

// On Plan: shows a week with its bar in the chart
export async function pickWeek(page: Page, index: number) {
  await page
    .getByRole('group', { name: 'Weeks' })
    .getByRole('button', { name: new RegExp(`^Week ${index}, `) })
    .click();
  await expect(weekDays(page)).toHaveAccessibleName(`Week ${index} days`);
}

// From Plan, to every week
export async function openAllWeeks(page: Page) {
  await page.getByRole('link', { name: 'All weeks', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'All weeks' })).toBeVisible();
  await expectStill(page);
}

// From Plan, to the page behind one of its rows
export async function openFromPlan(page: Page, name: 'Your plans' | 'Paces and zones' | 'Changes') {
  await page
    .getByRole('main')
    .getByRole('link', { name: new RegExp(`^${name} `) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expectStill(page);
}

// From Plan, to the sheet behind a row of Adjust
export async function openAdjust(page: Page, row: string) {
  await page.getByRole('button', { name: 'More ways to adjust' }).click();
  await page
    .getByRole('dialog', { name: 'Adjust your plan' })
    .getByRole('button', { name: new RegExp(`^${row} `) })
    .click();
}

export async function backToPlan(page: Page) {
  await page.getByRole('link', { name: 'Back to Plan', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan', exact: true })).toBeVisible();
  await expectStill(page);
}

// On Plan: what the page Changes lists, once it is open, newest first
export async function expectLastChange(page: Page, change: RegExp) {
  await openFromPlan(page, 'Changes');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveText(change);
  await backToPlan(page);
}

// From Plan and back, with the only change undone
export async function undoOnlyChange(page: Page) {
  await openFromPlan(page, 'Changes');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('No changes to undo.')).toBeVisible();
  await backToPlan(page);
}

export async function expectNoSidewaysScroll(page: Page) {
  const { wide, shown } = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth,
    shown: document.documentElement.clientWidth,
  }));
  expect(wide).toBeLessThanOrEqual(shown);
}

// The figures of a panel stay inside its padding and apart from each other
export async function expectFiguresFit(panel: Locator) {
  const [outer, ...figures] = await panel.evaluate((el) =>
    [el, ...el.querySelectorAll('.figure')].map((e) => {
      // With its text, which can be wider than a figure's cell
      const range = document.createRange();
      range.selectNode(e);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return { left, right, top, bottom };
    }),
  );
  if (!outer || figures.length === 0) throw new Error('The panel has no figures');
  figures.forEach((a, i) => {
    expect(a.left).toBeGreaterThanOrEqual(outer.left + 18);
    expect(a.right).toBeLessThanOrEqual(outer.right - 18);
    for (const b of figures.slice(i + 1))
      expect(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top).toBe(
        true,
      );
  });
}

export const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

// Until the next step is in place, as both have a Continue
export async function cont(page: Page) {
  await page.getByRole('button', { name: 'Continue' }).click();
  await expectStill(page);
}

export async function expectStep(page: Page, step: string) {
  await expect(page).toHaveURL(new RegExp(`#/setup/${step}$`));
}

// Presses only the days that are not on yet, so a prefilled answer stays as it is
export async function pickDays(page: Page, group: string, days: readonly string[]) {
  const picker = page.getByRole('group', { name: group, exact: true });
  for (const day of days) {
    const button = picker.getByRole('button', { name: day });
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  }
}

export async function you(page: Page) {
  await page.getByRole('button', { name: /^Regular/ }).click();
  await page
    .getByRole('group', { name: 'Injuries in the last year' })
    .getByRole('button', { name: 'No' })
    .click();
  await cont(page);
}

export async function week(page: Page) {
  await pickDays(page, 'Days you can run', ['Tuesday', 'Thursday', 'Saturday', 'Sunday']);
  await pickDays(page, 'Long run day', ['Sunday']);
  await cont(page);
}

type Unit = 'km' | 'miles';

const VOLUME: Record<Unit, { weekly: string; longest: string }> = {
  km: { weekly: '30', longest: '12' },
  miles: { weekly: '20', longest: '8' },
};

// A recent 10K result and some weekly volume
export async function fitness(page: Page, unit: Unit = 'km') {
  await page
    .getByRole('group', { name: 'Result distance' })
    .getByRole('button', { name: '10K' })
    .click();
  await page.getByLabel('Time', { exact: true }).fill('52:00');
  await page.getByLabel('Date', { exact: true }).fill(isoDaysFromToday(-30));
  await page.getByLabel(`Weekly ${unit}, last 4 wks`).fill(VOLUME[unit].weekly);
  await page.getByLabel(`Longest run, ${unit}`).fill(VOLUME[unit].longest);
  await cont(page);
}

export async function start(page: Page) {
  const options = page.getByRole('group', { name: 'Start date' }).getByRole('button');
  await expect(options.first()).toBeVisible();
  await options.and(page.locator(':enabled')).first().click();
  await cont(page);
}

export async function strengthOff(page: Page) {
  await page.getByRole('button', { name: /^Off/ }).click();
  await cont(page);
}

// The step defaults to the recommended style, so Continue is already enabled
export async function style(page: Page) {
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  await cont(page);
}

export async function createPlan(page: Page) {
  await page.getByRole('button', { name: 'Create plan' }).click();
}

const RUN_SEARCH_DAYS = 14;

// The panel of the day's run on Today, which opens its workout
export const runPanel = (page: Page) =>
  page.locator('a[href*="-run-"]').filter({ has: page.getByRole('heading', { level: 2 }) });

// Today must show a run session: from the opening day, step forward past rest and strength days to the first run
export async function expectToday(page: Page) {
  await expect(page).toHaveURL(/#\/today/);
  const shownDay = page.getByRole('group', { name: 'Week' }).locator('[aria-pressed="true"]');
  await expect(shownDay).toBeVisible();
  for (let i = 0; i < RUN_SEARCH_DAYS && !(await runPanel(page).isVisible()); i++) {
    const url = page.url();
    await shownDay.press('ArrowRight');
    await expect(page).not.toHaveURL(url);
    await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
  }
  await expect(runPanel(page)).toBeVisible();
}

export async function chooseUnit(page: Page, unit: Unit) {
  await page.getByRole('group', { name: 'Units' }).getByRole('button', { name: unit }).click();
}

// Starts the first plan from Today. Without a unit the km of the test's region stays; a unit is
// chosen in Settings first
export async function chooseKind(page: Page, label: string, unit?: Unit) {
  await page.goto('/');
  if (unit) {
    await page.getByRole('link', { name: 'Settings' }).click();
    await chooseUnit(page, unit);
    await page.goBack();
    await expectStill(page);
  }
  await page.getByRole('button', { name: 'Start a plan' }).click();
  await expectStep(page, 'kind');
  await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await cont(page);
}

export async function raceStep(page: Page, name = 'Spring 10K') {
  await expectStep(page, 'race');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Date', { exact: true }).fill(isoDaysFromToday(84));
  await page.getByRole('group', { name: 'Distance' }).getByRole('button', { name: '10K' }).click();
  await page.getByRole('group', { name: 'Course' }).getByRole('button', { name: 'Flat' }).click();
  await cont(page);
}

export async function createRacePlan(page: Page, unit?: Unit, name?: string) {
  await chooseKind(page, 'Train for a race', unit);
  await raceStep(page, name);
  await you(page);
  await week(page);
  await fitness(page, unit);
  await start(page);
  await strengthOff(page);
  await style(page);
  await expectStep(page, 'preview');
  await createPlan(page);
  await expectToday(page);
}

export type Quality = { id: string; date: string };

// Quality runs with paced steps, oldest first, read from the stored plan
export async function pacedQualityRuns(page: Page): Promise<Quality[]> {
  return page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('plansays.plan') ?? '{}');
    const sessions = plan.weeks.flatMap((w: { sessions: unknown[] }) => w.sessions);
    return sessions
      .filter(
        (s: { kind: string; quality: boolean; templateId: string; blocks: unknown }) =>
          s.kind === 'run' &&
          s.quality &&
          s.templateId !== 'time-trial-5k' &&
          JSON.stringify(s.blocks).includes('"pace"'),
      )
      .map((s: Quality) => ({ id: s.id, date: s.date }));
  });
}

export async function seedRun(page: Page, record: typeof run = run) {
  const { track, ...summary } = record;
  const { hasTrack, bests } = summarize(checkRunRecord(record));
  await page.evaluate(
    ([id, trackText, runsText]) => {
      localStorage.setItem(`plansays.track.${id}`, trackText);
      localStorage.setItem('plansays.runSummaries', runsText);
    },
    [record.id, JSON.stringify(track), JSON.stringify([{ ...summary, hasTrack, bests }])] as const,
  );
  await page.reload();
}

// Effects write the plan and the fitness log, so wait for both, and until nothing more is written
export async function storedData(page: Page): Promise<Record<string, string>> {
  const read = () => page.evaluate(() => ({ ...localStorage }) as Record<string, string>);
  let data: Record<string, string> = {};
  await expect
    .poll(async () => {
      const last = data;
      data = await read();
      return 'plansays.plan' in data && 'plansays.fitness' in data && isDeepStrictEqual(data, last);
    })
    .toBe(true);
  return data;
}
