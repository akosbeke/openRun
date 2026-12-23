import { textFor } from '@openrun/text';
import type { Language, Text } from '@openrun/text';
import type { Page } from '@playwright/test';
import { expectStep } from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';
import {
  DATA,
  DRAFT,
  RACE,
  done,
  expectFits,
  hard,
  open,
  race,
  seed,
  strength,
  workout,
} from './textFit';

test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce', locale: 'hu-HU' });

// Words that are right in both languages, beside single letters
const SAME: Record<string, readonly string[]> = {
  units: ['km', 'mi', 'bpm'],
  names: ['openRun', 'openGym', 'VDOT', 'MPL', 'JSON', 'CSV'],
  // Runners use the English word
  'terms of runners': ['taper', 'fartlek'],
  months: ['jan', 'nov', 'dec', 'december'],
  activities: ['HIIT', 'Pilates', 'snowboard', 'sport'],
  'spelled the same': ['app', 'Auto', 'is', 'max', 'most'],
};
// What the test typed, which stands in its own language
const TYPED = [RACE, DRAFT.you.injuryNotes];

const wordsOf = (texts: readonly string[]) =>
  new Set(texts.flatMap((text) => text.match(/\p{L}{2,}/gu) ?? []).map((w) => w.toLowerCase()));

const known = wordsOf(Object.values(SAME).flat());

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
  const unbroken = texts.map((text) => text.replaceAll('\u00a0', ' '));
  return wordsOf(
    unbroken.map((text) => TYPED.reduce((t, typed) => t.replaceAll(typed, ' '), text)),
  );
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
    await tap(page, plan.adjust);
    if (option !== undefined) await tap(page, adjust.option[option].title);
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
const setup = (step: string, kind = 'race'): Screen => ({
  name: `setup: ${step}`,
  hash: `/setup/${step}`,
  data: { 'openrun.setupDraft': { ...DRAFT, kind } },
});
const empty = (hash: string): Screen => ({ name: `no plan: ${hash}`, hash, data: {} });

const SCREENS: Record<string, readonly Screen[]> = {
  'setup and an app without a plan': [
    ...['/today', '/plan', '/activity'].map(empty),
    ...'kind race you week fitness start strength style preview'.split(' ').map((s) => setup(s)),
    ...['base', 'recovery', 'runWalk'].map((kind) => setup(kind, kind)),
  ],
  pages: [
    '/today',
    '/today?date=2026-12-14',
    '/today?date=2026-12-16',
    '/today?date=2026-12-18',
    '/today?date=2027-01-24',
    '/plan',
    '/activity',
    `/run/${run.id}`,
    '/records',
    '/fitness',
    '/insights',
    '/zones',
    '/settings',
    '/settings/data',
    ...[hard, done, strength, race].map(workout),
  ].map(page),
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
  ],
};

// What the phone holds from here on, instead of what it had
const store = (page: Page, data: Record<string, unknown>) =>
  page.evaluate(
    (items) => {
      localStorage.clear();
      for (const [key, value] of Object.entries(items))
        localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    },
    { 'openrun.unit': 'km', 'openrun.format': '5', ...data },
  );

async function show(page: Page, { hash, to }: Screen, language: Language, width: number) {
  await page.setViewportSize({ width, height: 780 });
  // Kept at the next start, after which the app takes it up
  await page.evaluate((chosen) => localStorage.setItem('openrun.language', chosen), language);
  await open(page, hash);
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  if (hash.startsWith('/setup/')) await expectStep(page, hash.replace('/setup/', ''));
  if (!to) return;
  await to(page, textFor(language));
  await expect(page.getByRole('dialog')).toHaveCount(1);
}

for (const [name, screens] of Object.entries(SCREENS))
  test(`in Hungarian, every text fits and none is English: ${name}`, async ({ page }) => {
    await seed(page, DATA);
    await page.goto('/');
    for (const screen of screens)
      await test.step(screen.name, async () => {
        if (screen.data) await store(page, screen.data);
        await show(page, screen, 'en', 360);
        const english = await shownWords(page);
        await show(page, screen, 'hu', 360);
        const words = await shownWords(page);
        expect(words.size).toBeGreaterThan(2);
        expect([...words].filter((word) => english.has(word) && !known.has(word))).toEqual([]);
        await expectFits(page, [16, 19]);
        if (screen.hash.startsWith('/setup/')) {
          await page.setViewportSize({ width: 320, height: 568 });
          await expectFits(page, [16]);
        }
        await page.setViewportSize({ width: 375, height: 812 });
        await expectFits(page, [24, 32]);
      });
  });
