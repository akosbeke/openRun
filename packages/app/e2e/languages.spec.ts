import { LANGUAGE_NAMES, textFor } from '@plansays/text';
import type { Language, Text } from '@plansays/text';
import type { Page } from '@playwright/test';
import { expectStep } from './helpers';
import exported from '../src/lib/export/example-export.json' with { type: 'json' };
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';
import {
  DATA,
  DRAFT,
  LONG_NAMES,
  RACE,
  SETUP_STEPS,
  START_TIMES,
  done,
  expectFits,
  expectLabelsFit,
  hard,
  open,
  race,
  seed,
  setTextSize,
  strength,
  workout,
} from './textFit';

test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });

const TRANSLATED = ['hu', 'de'] as const satisfies readonly Language[];
type Translated = (typeof TRANSLATED)[number];

// Words that are right in English too, beside single letters
const SAME: Record<Translated, Record<string, readonly string[]>> = {
  hu: {
    units: ['km', 'mi', 'bpm'],
    names: ['openGym', 'VDOT', 'MPL', 'JSON', 'CSV'],
    // Runners use the English word
    'terms of runners': ['taper', 'fartlek'],
    months: ['jan', 'nov', 'dec', 'december'],
    activities: ['HIIT', 'Pilates', 'snowboard', 'sport'],
    'spelled the same': ['add', 'app', 'Auto', 'be', 'is', 'max', 'most'],
  },
  de: {
    units: ['km', 'min', 'bpm'],
    names: ['openGym', 'VDOT', 'MPL', 'JSON', 'CSV'],
    // Runners use the English word
    'terms of runners': ['Pace', 'Paces', 'Pace-Check', 'Tempo'],
    distances: ['Marathon'],
    months: ['Jan', 'Nov'],
    activities: ['HIIT', 'Pilates', 'Yoga', 'Cardio', 'Kettlebells'],
    exercises: ['Suitcase Hold', 'Rollout'],
    'spelled the same': [
      'an',
      'App',
      'Browser',
      'Details',
      'in',
      'Max',
      'Minute',
      'moderate',
      'Name',
      'Open Source',
      'optional',
      'Plan',
      'so',
      'System',
      'Tracking',
      'Training',
      'Zone',
    ],
  },
};
// What the test typed, which stands in its own language
const TYPED = [RACE, DRAFT.you.injuryNotes];
// The app's name is English in every language, also where Today speaks with it
const APP_NAME = /Plan[ -]Says[ -]Run|^Plan says:/g;
// The commit behind the version, whose letters can look like a word
const COMMIT = /\+[0-9a-f]{8}\b/g;

const wordsOf = (texts: readonly string[]) =>
  new Set(texts.flatMap((text) => text.match(/\p{L}{2,}/gu) ?? []).map((w) => w.toLowerCase()));

// The words on screen, also those a screen reader says. A language's own name stands in itself
async function shownWords(page: Page) {
  const texts = await page.locator('#root').evaluate((root) => {
    const own = (el: Element) => el.closest('[lang]') !== document.documentElement;
    const found = [...root.querySelectorAll('[aria-label], [placeholder], [alt]')].flatMap((el) =>
      ['aria-label', 'placeholder', 'alt'].map((name) => el.getAttribute(name) ?? ''),
    );
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.parentElement && !own(node.parentElement)) found.push(node.textContent ?? '');
    return found;
  });
  const plain = texts.map((text) =>
    text.replaceAll('\u00a0', ' ').replace(APP_NAME, ' ').replace(COMMIT, ' '),
  );
  return wordsOf(plain.map((text) => TYPED.reduce((t, typed) => t.replaceAll(typed, ' '), text)));
}

type Screen = {
  name: string;
  hash: string;
  data?: Record<string, unknown>;
  // Opens the sheet to look at, from the page
  to?: (page: Page, text: Text) => Promise<void>;
};

const tap = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^${name}`) }).click();

const adjust =
  (option?: keyof Text['adjust']['option']) =>
  async (page: Page, { adjust, plan }: Text) => {
    await tap(page, plan.adjustPanel.more);
    if (option === undefined) return;
    const words: { title: string; row?: string } = adjust.option[option];
    await tap(page, words.row ?? words.title);
  };

const session =
  (option?: keyof Text['adjust']['sessionOption']) =>
  async (page: Page, { adjust, plan }: Text) => {
    await tap(page, plan.session.page.more);
    if (option !== undefined) await tap(page, adjust.sessionOption[option].title);
  };

const page = (hash: string): Screen => ({ name: hash, hash });
const sheet = (name: string, hash: string, to: NonNullable<Screen['to']>): Screen => ({
  name,
  hash,
  to,
});
const setup = (step: string, kind: string): Screen => ({
  name: `setup: ${step}`,
  hash: `/setup/${step}`,
  data: { 'plansays.setupDraft': { ...DRAFT, kind } },
});
// With a start time on every session
const timed = (hash: string): Screen => ({
  name: `start time: ${hash}`,
  hash,
  data: { ...DATA, 'plansays.startTimes': START_TIMES },
});
const empty = (hash: string): Screen => ({ name: `no plan: ${hash}`, hash, data: {} });

// An export with more to say: a run and a setting that can't be read, and a gap of its own
const FILE = JSON.stringify({
  ...exported,
  settings: { ...exported.settings, theme: 'sepia' },
  runs: [...exported.runs, {}],
  missing: [{ kind: 'track', id: 'run-outdoor' }],
});

// Left out: /settings/developer, the picker of test plans for developers, which stays English
const SCREENS: Record<string, readonly Screen[]> = {
  'setup and an app without a plan': [
    ...['/today', '/plan', '/activity'].map(empty),
    ...Object.entries(SETUP_STEPS).flatMap(([kind, steps]) =>
      steps.map((step) => setup(step, kind)),
    ),
  ],
  pages: [
    '/today',
    '/today?date=2026-12-14',
    '/today?date=2026-12-16',
    // A long weekday beside the way back to today
    '/today?date=2026-12-17',
    '/today?date=2026-12-18',
    '/today?date=2027-01-24',
    '/plan',
    '/weeks',
    '/plans',
    '/paces',
    '/changes',
    '/activity',
    '/activities',
    `/run/${run.id}`,
    '/records',
    '/fitness',
    '/insights',
    '/zones',
  ].map(page),
  // Apart from the others: one test for all of them takes too long on CI
  'settings and workouts': [
    '/settings',
    // In a browser these show Settings; calendar.spec.ts and SettingsServer.test.tsx have the pages
    '/settings/calendar',
    '/settings/server',
    '/settings/data',
    ...[hard, done, strength, race].map(workout),
  ].map(page),
  'start times': [
    ...[
      '/today?date=2026-12-16',
      '/today?date=2026-12-17',
      '/today?date=2027-01-24',
      '/plan',
      '/weeks',
    ],
    ...[hard, strength, race].map(workout),
  ].map(timed),
  // The server and which training to keep are only on the iPhone: KeepWhichSheet.test.tsx
  sheets: [
    sheet('Adjust', '/plan', adjust()),
    sheet('Race time', '/plan', adjust('raceTime')),
    sheet('Days', '/plan', adjust('days')),
    sheet('Style', '/plan', adjust('style')),
    sheet('Activity', '/plan', adjust('activity')),
    sheet('Hot day', workout(hard), session('heat')),
    sheet('Hot day, refused', workout(hard), async (page, text) => {
      await session('heat')(page, text);
      await page.getByRole('dialog').getByRole('textbox').fill('70');
      await tap(page, text.adjust.preview);
      await expect(page.getByRole('alert')).toBeVisible();
    }),
    sheet('Altitude', '/plan', adjust('altitude')),
    sheet('Session', workout(hard), session()),
    sheet('Start time', workout(hard), session('startTime')),
    sheet('Shorten', workout(hard), session('shorten')),
    sheet('Move', workout(hard), session('move')),
    sheet('A change', workout(hard), async (page, text) => {
      await session('move')(page, text);
      await page
        .getByRole('dialog')
        .getByRole('listitem')
        .locator('button:enabled')
        .first()
        .click();
      await expect(page.getByRole('button', { name: text.adjust.proposal.apply })).toBeVisible();
    }),
    sheet('Log', '/today', (page, text) => tap(page, text.plan.session.logRun)),
    sheet('Delete', '/settings/data', (page, { data }) => tap(page, data.remove.title)),
    sheet('Restore', '/settings/data', (page) =>
      page.locator('input[type="file"]').setInputFiles({
        name: 'plansays.json',
        mimeType: 'application/json',
        buffer: Buffer.from(FILE),
      }),
    ),
  ],
};

// The pages with the tab bar
const TABS = ['/today', '/plan', '/activity'];

// What the phone holds from here on, instead of what it had
const store = (page: Page, data: Record<string, unknown>) =>
  page.evaluate(
    (items) => {
      localStorage.clear();
      for (const [key, value] of Object.entries(items))
        localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    },
    { 'plansays.unit': 'km', 'plansays.format': '7', ...data },
  );

async function show(page: Page, { hash, to }: Screen, language: Language, width: number) {
  await page.setViewportSize({ width, height: 780 });
  // Kept at the next start, after which the app takes it up
  await page.evaluate((chosen) => localStorage.setItem('plansays.language', chosen), language);
  await open(page, hash);
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  if (hash.startsWith('/setup/')) await expectStep(page, hash.replace('/setup/', ''));
  if (!to) return;
  await to(page, textFor(language));
  await expect(page.getByRole('dialog')).toHaveCount(1);
}

for (const language of TRANSLATED)
  test.describe(LANGUAGE_NAMES[language], () => {
    test.use({ locale: language });
    const known = wordsOf(Object.values(SAME[language]).flat());

    for (const [name, screens] of Object.entries(SCREENS))
      test(`every text fits and none is English: ${name}`, async ({ page }) => {
        await seed(page, DATA);
        await page.goto('/');
        for (const screen of screens)
          await test.step(screen.name, async () => {
            if (screen.data) await store(page, screen.data);
            await show(page, screen, 'en', 360);
            const english = await shownWords(page);
            await show(page, screen, language, 360);
            const words = await shownWords(page);
            expect(words.size).toBeGreaterThan(2);
            expect([...words].filter((word) => english.has(word) && !known.has(word))).toEqual([]);
            await expectFits(page, [16, 19]);
            await page.setViewportSize({ width: 320, height: 568 });
            await expectFits(page, [16]);
            if (screen.hash.startsWith('/setup/')) await expectLabelsFit(page, 1);
            if (TABS.includes(screen.hash) && !screen.to) await expectLabelsFit(page, TABS.length);
            await page.setViewportSize({ width: 375, height: 812 });
            await expectFits(page, [24, 32]);
          });
      });

    test('a rest day fits beside its chevron on the narrowest phones in the largest text', async ({
      page,
    }) => {
      await seed(page, DATA);
      await page.goto('/');
      await show(page, { name: 'plan', hash: '/plan' }, language, 320);
      await setTextSize(page, 32);
      await expect(page.locator('html')).toHaveAttribute('data-rows', 'stacked');
      const gaps = await page.locator('a.plan-day:has(> .plan-day-rest)').evaluateAll((rows) =>
        rows.map((row) => {
          const text = document.createRange();
          text.selectNodeContents(row.querySelector('.plan-day-rest') as Element);
          const mark = row.querySelector('.plan-day-mark') as Element;
          return mark.getBoundingClientRect().left - text.getBoundingClientRect().right;
        }),
      );
      expect(gaps.length).toBeGreaterThan(0);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(4);
    });

    test('the longest names of sessions fit', async ({ page }) => {
      await seed(page, DATA);
      await page.goto('/');
      await store(page, LONG_NAMES.data);
      const hashes = LONG_NAMES.sessions.flatMap((s) => [`/today?date=${s.date}`, workout(s)]);
      for (const hash of ['/plan', '/weeks', ...hashes])
        await test.step(hash, async () => {
          await show(page, { name: hash, hash }, language, 320);
          await expectFits(page, [16]);
          await page.setViewportSize({ width: 360, height: 780 });
          await expectFits(page, [16]);
        });
    });
  });
