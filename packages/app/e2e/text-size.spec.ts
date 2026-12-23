import type { Page } from '@playwright/test';
import { expectStep } from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';
import {
  DATA,
  DRAFT,
  done,
  expectFits,
  hard,
  open,
  race,
  seed,
  setTextSize,
  strength,
  workout,
} from './textFit';

test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });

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
