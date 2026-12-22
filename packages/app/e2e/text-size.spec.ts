import { readFileSync } from 'node:fs';
import { checkRunRecord, generatePlan, logSession, summarize } from '@openrun/engine';
import type { Page } from '@playwright/test';
import { expectNoSidewaysScroll, expectStill, expectStep, frames, storedPlan } from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';

const TODAY = '2026-12-15';
const RACE = 'Internationaler Spreewald-Marathon Lübben';

test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });

const benchmark = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
);

// A plan in its fourth week, with every run before today done and one of them recorded
function currentPlan() {
  let plan = generatePlan({
    ...benchmark,
    startDate: '2026-11-23',
    race: { ...benchmark.race, name: RACE, date: '2027-01-24' },
    fitness: {
      ...benchmark.fitness,
      results: [{ distanceM: 10000, timeS: 3120, date: '2026-11-15' }],
    },
  });
  for (const { kind, id, date } of plan.weeks.flatMap((w) => w.sessions)) {
    if (kind !== 'run' || date >= TODAY) continue;
    const log = { sessionId: id, date, status: 'done', effort: 3 } as const;
    plan = logSession(plan, date === run.date ? { ...log, runId: run.id } : log, date);
  }
  return plan;
}

const plan = currentPlan();
const sessions = plan.weeks.flatMap((w) => w.sessions);
const hard = sessions.find(
  (s) => s.kind === 'run' && s.quality && s.templateId !== 'time-trial-5k' && s.date > TODAY,
);
const done = sessions.find((s) => s.kind === 'run' && s.date === run.date);
const strength = sessions.find((s) => s.kind === 'strength' && s.date > TODAY);
const race = sessions.find((s) => s.kind === 'race');
if (!hard || !done || !strength || !race) throw new Error('The plan misses a session');

const { track, ...summary } = run;
const DATA = {
  ...storedPlan(plan, [
    {
      id: 'h1',
      note: { kind: 'move', session: 'easy', fromDate: '2026-12-10', toDate: '2026-12-11' },
      appliedAt: '2026-12-10T10:00:00.000Z',
      before: plan,
    },
  ]),
  'openrun.runSummaries': [{ ...summary, ...summarize(checkRunRecord(run)) }],
  [`openrun.track.${run.id}`]: track,
  'openrun.hr': { maxHr: 198 },
};

const DRAFT = {
  v: 1,
  mode: 'first',
  kind: 'race',
  race: { name: RACE, date: '2027-03-14', distance: '10k', elevation: 'flat', goalTimeS: 2900 },
  base: { ceilingKm: 40, weeks: 8 },
  recovery: { distance: '10k', date: '2026-12-13' },
  you: { level: 3, injuryHistory: true, injuryNotes: 'Left calf', age: 35 },
  week: { runsPerWeek: 4, availableDays: ['tue', 'thu', 'sat', 'sun'], longRunDay: 'sun' },
  fitness: {
    result: { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
    weeklyVolumeKm: 34,
    longestRunKm: 11,
  },
  runWalk: { minutes: 5 },
  startDate: '2026-12-21',
  strength: {
    mode: 'checklist',
    enabled: true,
    sessionsPerWeek: 2,
    availableDays: ['tue', 'thu'],
    legDay: 'withHardRuns',
    focus: 'overall',
    minutes: 45,
    equipment: 'gym',
  },
  style: { volume: 'steady', difficulty: 'balanced' },
};

async function seed(page: Page, data: Record<string, unknown>, unit: 'km' | 'mi' = 'km') {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));
  // Before the app starts, as it would start a setup draft; only once, so later changes stay
  await page.addInitScript(
    ([items, u]) => {
      if (localStorage.getItem('openrun.unit') !== null) return;
      localStorage.setItem('openrun.unit', u);
      localStorage.setItem('openrun.format', '5');
      for (const [key, value] of Object.entries(items))
        localStorage.setItem(key, JSON.stringify(value));
    },
    [data, unit] as const,
  );
}

const setTextSize = (page: Page, px: number) =>
  page.evaluate((size) => (document.documentElement.style.fontSize = `${size}px`), px);

async function open(page: Page, hash: string, textSize = 16) {
  // A fresh start: the app that is open could still redirect a new hash
  await page.goto('about:blank');
  await page.goto(`/#${hash}`);
  await expect(page.locator('main > *').first()).toBeVisible();
  await setTextSize(page, textSize);
  await frames(page);
}

// Texts wider than their box or their panel, words cut in two, numbers without their unit, and texts
// that overlap. Left out: charts, which keep their size, the weeks beside the shown one, and setup's
// footer, which the page scrolls under
const badTexts = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('[role="dialog"]') ?? document.querySelector('#root');
    if (!root) throw new Error('No page');
    const skip =
      'svg, .visually-hidden, .rep-table thead, .zones-table thead, [inert], .chart, .volume-chart-wrap, .pace-chart, nav, .setup-footer';
    const bad: string[] = [];
    const lines: { text: string; box: DOMRect; node: Node }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || !parent || parent.closest(skip) || parent.tagName === 'OPTION') continue;
      // Near the largest size, the splits and the zones take 10 of their panel's padding
      const isLargest = parseFloat(getComputedStyle(document.documentElement).fontSize) > 24;
      const slack = isLargest && parent.closest('.table-tight') ? 11 : 1;
      const range = document.createRange();
      range.selectNodeContents(node);
      const isBroken = (start: number, length: number) => {
        range.setStart(node, start);
        range.setEnd(node, start + length);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
      };
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      for (
        let box: Element | null = parent;
        box && box !== root.parentElement;
        box = box.parentElement
      ) {
        const style = getComputedStyle(box);
        if (style.display.startsWith('inline') || style.display === 'contents') continue;
        const { left, right } = box.getBoundingClientRect();
        const isWide = rects.some(
          (r) =>
            r.left < left + parseFloat(style.paddingLeft) - slack ||
            r.right > right - parseFloat(style.paddingRight) + slack,
        );
        if (isWide) {
          bad.push(`"${text}" is wider than ${box.tagName} ${box.className}`);
          break;
        }
      }
      for (const { 0: word, index } of text.matchAll(/[^\s\-–/·]+/g)) {
        const start = (node.textContent ?? '').indexOf(text) + index;
        // The first word of the race is wider than a title has room for
        if (word !== 'Internationaler' && isBroken(start, word.length))
          bad.push(`"${word}" breaks in "${text}"`);
      }
      if (parent.closest('td, th, .step, .checklist, .next-run, .today .row-title'))
        for (const { 0: value, index } of (node.textContent ?? '').matchAll(
          /\d+\s×\s\d+|[\d:.–]+\s(?:\/?(?:km|mi)|m|s|min|bpm|mph)\b|[\d:.]+–[\d:.]+|Zone \d/g,
        ))
          if (isBroken(index, value.length)) bad.push(`"${value}" breaks in "${text}"`);
      for (const box of rects) lines.push({ text, box, node });
    }
    // A glyph box is a little higher than its line, so only its middle half counts
    const middle = ({ top, height }: DOMRect) =>
      [top + height / 4, top + (height * 3) / 4] as const;
    lines.forEach((a, i) => {
      const [top, bottom] = middle(a.box);
      for (const b of lines.slice(i + 1)) {
        const [otherTop, otherBottom] = middle(b.box);
        if (
          a.node !== b.node &&
          a.box.left < b.box.right - 1 &&
          b.box.left < a.box.right - 1 &&
          top < otherBottom &&
          otherTop < bottom
        )
          bad.push(`"${a.text}" overlaps "${b.text}"`);
      }
    });
    for (const field of root.querySelectorAll<HTMLInputElement>('.zones-limit, .stepper-value'))
      if (field.scrollWidth > field.clientWidth) bad.push(`The field ${field.className} cuts`);
    return bad;
  });

// Just under the layouts of large text, the step of iOS whose rows keep their picture, the steps above,
// and the largest
const SIZES = [17.5, 18, 19, 21, 24, 32];

async function expectFits(page: Page) {
  await expectStill(page);
  const bad: Record<string, string[]> = {};
  for (const size of SIZES) {
    await setTextSize(page, size);
    const html = page.locator('html');
    if (size < 17.6) await expect(html).not.toHaveAttribute('data-text');
    else await expect(html).toHaveAttribute('data-text', 'large');
    await frames(page);
    await expectNoSidewaysScroll(page);
    const texts = await badTexts(page);
    if (texts.length > 0) bad[`${size} px`] = texts;
  }
  expect(bad).toEqual({});
}

const workout = (s: { id: string; date: string }) =>
  `/workout/${encodeURIComponent(s.id)}?date=${s.date}`;

for (const unit of ['km', 'mi'] as const)
  test.describe(`larger text, in ${unit}`, () => {
    test('the pages fit', async ({ page }) => {
      await seed(page, DATA, unit);
      for (const hash of [
        '/today',
        '/today?date=2026-12-14',
        '/today?date=2026-12-16',
        '/today?date=2027-01-24',
        '/plan',
        '/activity',
        `/run/${run.id}`,
        '/records',
        '/fitness',
        '/insights',
        '/zones',
        '/settings',
        '/settings/server',
        '/settings/data',
        '/plans',
        workout(hard),
        workout(done),
        workout(strength),
        workout(race),
      ])
        await test.step(hash, async () => {
          await open(page, hash);
          await expectFits(page);
        });
    });

    test('the sheets fit', async ({ page }) => {
      await seed(page, DATA, unit);
      const sheet = page.getByRole('dialog');
      await open(page, '/plan');
      await page.getByRole('button', { name: 'Adjust plan' }).click();
      await expect(sheet).toBeVisible();
      await expectFits(page);
      for (const name of ['Change running days', 'Volume and difficulty']) {
        await open(page, '/plan');
        await page.getByRole('button', { name: 'Adjust plan' }).click();
        await sheet.getByRole('button', { name }).click();
        await expect(page.getByRole('dialog', { name: 'Adjust your plan' })).toHaveCount(0);
        await expectFits(page);
      }

      await open(page, workout(hard));
      await page.getByRole('button', { name: 'More' }).click();
      await expect(sheet).toBeVisible();
      await expectFits(page);
      await sheet.getByRole('button', { name: /^Shorten/ }).click();
      await expect(page.getByRole('dialog', { name: 'Shorten' })).toBeVisible();
      await expectFits(page);

      await open(page, workout(hard));
      await page.getByRole('button', { name: 'More' }).click();
      await sheet.getByRole('button', { name: /^Move to another day/ }).click();
      await expect(page.getByRole('dialog', { name: 'Move to another day' })).toBeVisible();
      await expectFits(page);
      await sheet.getByRole('listitem').locator('button:enabled').first().click();
      await expect(page.getByRole('button', { name: 'Apply' })).toBeVisible();
      await expectFits(page);

      await page.clock.setFixedTime(new Date(`${hard.date}T12:00:00+01:00`));
      await open(page, workout(hard));
      await page.getByRole('button', { name: 'Log run' }).click();
      await expect(sheet).toBeVisible();
      await expectFits(page);
      await sheet.getByRole('button', { name: 'Treadmill' }).click();
      await expectFits(page);
    });

    const steps = 'kind race you week fitness start strength style preview'.split(' ');
    const kinds = { race: steps, base: ['base'], recovery: ['recovery'], runWalk: ['runWalk'] };
    for (const [kind, shown] of Object.entries(kinds))
      test(`setup fits: ${kind}`, async ({ page }) => {
        await seed(page, {}, unit);
        // At every start, as the app saves its own draft
        await page.addInitScript(
          (draft) => localStorage.setItem('openrun.setupDraft', draft),
          JSON.stringify({ ...DRAFT, kind }),
        );
        for (const step of shown)
          await test.step(step, async () => {
            await open(page, `/setup/${step}`);
            await expectStep(page, step);
            await expectFits(page);
          });
      });
  });

test('rows keep their picture one step of iOS above the normal size', async ({ page }) => {
  await seed(page, DATA);
  for (const [hash, picture] of [
    ['/activity', '.past-run-row > :is(.shape, .block-shape)'],
    ['/plan', '.plan-day > :is(.shape, .block-shape)'],
  ] as const) {
    await open(page, hash, 16 * 1.12);
    await expect(page.locator(picture).first()).toBeVisible();
    await setTextSize(page, 16 * 1.24);
    await expect(page.locator('html')).toHaveAttribute('data-rows', 'stacked');
    await expect(page.locator(picture).first()).toBeHidden();
  }
});

test('a rest day stands in the middle of its row', async ({ page }) => {
  await seed(page, DATA);
  await open(page, '/plan', 18);
  const off = await page.locator('.plan-day:has(> .plan-day-rest)').evaluateAll((rows) =>
    rows.map((row) => {
      const middle = (el: Element) => {
        const { top, bottom } = el.getBoundingClientRect();
        return (top + bottom) / 2;
      };
      return Math.max(...[...row.children].map((el) => Math.abs(middle(el) - middle(row))));
    }),
  );
  expect(off.length).toBeGreaterThan(0);
  expect(Math.max(...off)).toBeLessThan(0.6);
});

const fontSize = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

test('the normal text size is the one of the design', async ({ page }) => {
  await seed(page, DATA);
  await open(page, '/settings');
  expect(await fontSize(page, '.row-title')).toBe(17);
  await expect(page.locator('html')).not.toHaveAttribute('data-text');
  await open(page, '/today?date=2026-12-16');
  expect(await fontSize(page, '.hero-title:not(.hero-title-small)')).toBe(50);
  await open(page, '/plans');
  expect(await fontSize(page, 'textarea')).toBe(16);
  await page.evaluate(
    (draft) => localStorage.setItem('openrun.setupDraft', draft),
    JSON.stringify(DRAFT),
  );
  await open(page, '/setup/race');
  expect(await fontSize(page, 'input')).toBe(17);
});

test('text follows a change of size while the app is open', async ({ page }) => {
  await seed(page, DATA);
  await open(page, '/settings');
  const row = await fontSize(page, '.row-title');
  await setTextSize(page, 32);
  expect(await fontSize(page, '.row-title')).toBe(2 * row);
  await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
  await setTextSize(page, 17);
  await expect(page.locator('html')).not.toHaveAttribute('data-text');
  await setTextSize(page, 18);
  await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
});

// The day's title takes two lines at the normal size and more at a large one
test('the title of a day gets its small size when larger text needs it', async ({ page }) => {
  await seed(page, DATA);
  await open(page, workout(hard));
  const title = page.locator('.hero-title');
  await expect(title).not.toHaveClass(/hero-title-small/);
  await setTextSize(page, 32);
  await expect(title).toHaveClass(/hero-title-small/);
  await setTextSize(page, 16);
  await expect(title).not.toHaveClass(/hero-title-small/);
});

test('a field never gets text under 16 px', async ({ page }) => {
  await seed(page, DATA);
  await open(page, '/zones', 10);
  expect(await fontSize(page, '.zones-limit')).toBe(16);
});
