import { readFileSync } from 'node:fs';
import { checkRunRecord, generatePlan, logSession, summarize } from '@plansays/engine';
import type { Session } from '@plansays/engine';
import { UNIT_PATTERN } from '@plansays/text';
import type { Page } from '@playwright/test';
import { expectNoSidewaysScroll, expectStill, frames, storedPlan } from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect } from './test';

// A phone in the middle of a plan and a setup draft with every answer, and what is checked on their
// screens: that every text fits, whatever its size and language

const TODAY = '2026-12-15';
export const RACE = 'Internationaler Spreewald-Marathon Lübben';

const request = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../engine/fixtures/${name}.json`, import.meta.url), 'utf8'));
const benchmark = request('benchmark');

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
function sessionThat(matches: (s: Session) => boolean, { weeks } = plan): Session {
  const session = weeks.flatMap((w) => w.sessions).find(matches);
  if (!session) throw new Error('The plan misses a session');
  return session;
}
export const hard = sessionThat(
  (s) => s.kind === 'run' && s.quality && s.templateId !== 'time-trial-5k' && s.date > TODAY,
);
export const done = sessionThat((s) => s.kind === 'run' && s.date === run.date);
export const strength = sessionThat((s) => s.kind === 'strength' && s.date > TODAY);
export const race = sessionThat((s) => s.kind === 'race');

// Every session of the plan at the widest time of day
export const START_TIMES = Object.fromEntries(
  plan.weeks.flatMap((w) => w.sessions).map((s) => [s.id, '20:00']),
);

const { track, ...summary } = run;
export const DATA = {
  ...storedPlan(plan, [
    {
      id: 'h1',
      note: { kind: 'move', session: 'easy', fromDate: '2026-12-10', toDate: '2026-12-11' },
      appliedAt: '2026-12-10T10:00:00.000Z',
      before: plan,
    },
  ]),
  'plansays.runSummaries': [{ ...summary, ...summarize(checkRunRecord(run)) }],
  [`plansays.track.${run.id}`]: track,
  'plansays.hr': { maxHr: 198 },
};

// A plan in miles with the sessions of the longest names
const marathon = generatePlan({ ...request('marathon315'), unit: 'mi' });
export const LONG_NAMES = {
  data: { ...storedPlan(marathon), 'plansays.unit': 'mi' },
  sessions: (['long-mp-blocks', 'sharpener', 'cruise-1mi', 'cruise-1.5mi'] as const).map((nameId) =>
    sessionThat((s) => s.kind === 'run' && s.nameId === nameId, marathon),
  ),
};

export const DRAFT = {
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

// The pages of setup for each kind of plan
export const SETUP_STEPS = {
  race: ['kind', 'race', 'you', 'week', 'fitness', 'start', 'strength', 'style', 'preview'],
  base: ['base'],
  recovery: ['recovery'],
  runWalk: ['runWalk'],
};

export async function seed(page: Page, data: Record<string, unknown>, unit: 'km' | 'mi' = 'km') {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));
  // Before the app starts, as it would start a setup draft; only once, so later changes stay
  await page.addInitScript(
    ([items, u]) => {
      if (localStorage.getItem('plansays.unit') !== null) return;
      localStorage.setItem('plansays.unit', u);
      localStorage.setItem('plansays.format', '7');
      for (const [key, value] of Object.entries(items))
        localStorage.setItem(key, JSON.stringify(value));
    },
    [data, unit] as const,
  );
}

export const setTextSize = (page: Page, px: number) =>
  page.evaluate((size) => (document.documentElement.style.fontSize = `${size}px`), px);

export async function open(page: Page, hash: string, textSize = 16) {
  // A fresh start: the app that is open could still redirect a new hash
  await page.goto('about:blank');
  await page.goto(`/#${hash}`);
  await expect(page.locator('main > *').first()).toBeVisible();
  await setTextSize(page, textSize);
  await frames(page);
}

// Texts wider than their box or their panel, words cut in two, numbers without their unit, and texts
// that overlap. Left out: charts, which keep their size, the weeks beside the shown one, and the tab
// bar and setup's footer, which the page scrolls under and expectLabelsFit checks
const badTexts = (page: Page) =>
  page.evaluate((unit) => {
    const root = document.querySelector('[role="dialog"]') ?? document.querySelector('#root');
    if (!root) throw new Error('No page');
    const skip =
      'svg, .visually-hidden, .rep-table thead, .zones-table thead, [inert], .chart, .volume-chart-wrap, .pace-chart, nav, .setup-footer';
    // Not every browser has the syllables of each language
    const probe = document.body.appendChild(document.createElement('div'));
    probe.style.cssText = 'position: fixed; width: 0; hyphens: auto';
    probe.textContent = 'Wettkampfwoche';
    const [oneLine, inSyllables] = ['manual', 'auto'].map((hyphens) => {
      probe.style.hyphens = hyphens;
      return probe.clientHeight;
    });
    const hyphenates = inSyllables !== oneLine;
    probe.remove();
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
      // Outside English Plan Says Run's own names break at a syllable, which leaves at least 4 letters on
      // each side. A browser without hyphenation breaks them anywhere, so there they are not judged
      const isOwn = parent.closest('.own-words:not(:lang(en))') !== null;
      for (const { 0: word, index } of hyphenates && isOwn
        ? (node.textContent ?? '').matchAll(/[\p{L}\d%\u00ad-]+/gu)
        : []) {
        const tops = [...word].map((_, i) => {
          range.setStart(node, index + i);
          range.setEnd(node, index + i + 1);
          // Where a line starts, the first of two boxes is the hyphen before it
          return Math.round([...range.getClientRects()].at(-1)?.top ?? 0);
        });
        const isCut = tops.some(
          (top, i) =>
            i > 0 &&
            top !== tops[i - 1] &&
            !/[-\u00ad]/.test(word[i - 1] ?? '') &&
            (i < 4 || word.length - i < 4),
        );
        if (isCut) bad.push(`"${word}" breaks inside a syllable in "${text}"`);
      }
      const words = isOwn ? [] : text.matchAll(/[^\s\-–/·]+/g);
      for (const { 0: word, index } of words) {
        const start = (node.textContent ?? '').indexOf(text) + index;
        // The first word of the race is wider than a title has room for
        if (word !== 'Internationaler' && isBroken(start, word.length))
          bad.push(`"${word}" breaks in "${text}"`);
      }
      const measures = new RegExp(
        String.raw`\d+\s×\s\d+|\d\s/\s[\d.,]+|[\d:.,–]*\d\s(?:${unit})`,
        'gu',
      );
      const inTable = /[\d:.]+–[\d:.]+|Zone \d|\d\. zóna/g;
      // It can also break at another width, if its space is not a no-break one
      const wraps = getComputedStyle(parent).whiteSpace !== 'nowrap';
      for (const { 0: value } of (node.textContent ?? '').matchAll(measures))
        if (wraps && value.includes(' ')) bad.push(`"${value}" can break in "${text}"`);
      for (const pattern of parent.closest(
        'td, th, .step, .checklist, .next-run, .today .row-title',
      )
        ? [measures, inTable]
        : [measures])
        for (const { 0: value, index } of (node.textContent ?? '').matchAll(pattern))
          // The unit can start a word that breaks at a syllable: "1,5 mérföl-desek"
          if (
            isBroken(index, isOwn ? value.replace(/(?<=\p{L})\p{L}+$/u, '').length : value.length)
          )
            bad.push(`"${value}" breaks in "${text}"`);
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
  }, UNIT_PATTERN);

// Just under the layouts of large text, the step of iOS whose rows keep their picture, the steps above,
// and the largest
const SIZES = [17.5, 18, 19, 21, 24, 32];

export async function expectFits(page: Page, sizes: readonly number[] = SIZES) {
  await expectStill(page);
  const bad: Record<string, string[]> = {};
  for (const size of sizes) {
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

// The labels of the tab bar and of setup's footer, which badTexts leaves out: larger than
// their link or button, out of their bar, cut in two inside a word, or over the label beside them
const badLabels = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    const range = document.createRange();
    const labels = [...document.querySelectorAll('.tabbar a, .setup-footer button')].map((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (!node || walker.nextNode()) throw new Error('A label is not one text');
      const text = node.textContent ?? '';
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()];
      const box = el.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      const isOut = rects.some(
        (r) =>
          r.left < box.left + parseFloat(paddingLeft) - 1 ||
          r.right > box.right - parseFloat(paddingRight) + 1 ||
          r.top < box.top - 1 ||
          r.bottom > box.bottom + 1,
      );
      if (isOut) bad.push(`"${text}" is larger than its ${el.tagName}`);
      // A label of the tab bar makes its link wider
      const bar = el.closest('.tabbar, .setup-footer')?.getBoundingClientRect();
      if (!bar || box.left < bar.left - 1 || box.right > bar.right + 1)
        bad.push(`"${text}" stands out of its bar`);
      for (const { 0: word, index } of text.matchAll(/\S+/g)) {
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
        if (lines.size > 1) bad.push(`"${word}" breaks in "${text}"`);
      }
      return { text, rects };
    });
    labels.forEach((a, i) => {
      for (const b of labels.slice(i + 1))
        if (
          a.rects.some((r) =>
            b.rects.some(
              (s) => r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom,
            ),
          )
        )
          bad.push(`"${a.text}" overlaps "${b.text}"`);
    });
    return { bad, count: labels.length };
  });

// On the narrowest phones, at the normal and the largest size. count: how many labels there are
export async function expectLabelsFit(page: Page, count: number) {
  await expectStill(page);
  for (const width of [320, 360])
    for (const size of [16, 32]) {
      await page.setViewportSize({ width, height: 780 });
      await setTextSize(page, size);
      await frames(page);
      expect(await badLabels(page), `${width} wide, ${size} px`).toEqual({ bad: [], count });
    }
}

export const workout = (s: { id: string; date: string }) =>
  `/workout/${encodeURIComponent(s.id)}?date=${s.date}`;
