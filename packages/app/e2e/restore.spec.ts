import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import {
  chooseKind,
  cont,
  createPlan,
  createRacePlan,
  expectToday,
  fitness,
  openFromPlan,
  seedRun,
  start,
  storedData,
  strengthOff,
  style,
  week,
  you,
} from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';

const TRACK_POINTS = 2000;
const TOO_MANY_RUNS = 200; // about 12 MB of tracks; the browser keeps 5 MB

async function createBasePlan(page: Page) {
  await chooseKind(page, 'Build a base');
  await page.getByRole('button', { name: /^12 weeks/ }).click();
  await cont(page);
  await you(page);
  await week(page);
  await fitness(page);
  await start(page);
  await strengthOff(page);
  await style(page);
  await createPlan(page);
  await expectToday(page);
}

async function exportText(page: Page): Promise<string> {
  await page.goto('/#/settings/data');
  await storedData(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export everything/ }).click();
  return readFile(await (await download).path(), 'utf8');
}

async function pickFile(page: Page, text: string) {
  await page
    .getByLabel('Restore from a file')
    .and(page.locator('input'))
    .setInputFiles({
      name: 'plansays.json',
      mimeType: 'application/json',
      buffer: Buffer.from(text),
    });
}

const preview = (page: Page) => page.getByRole('dialog', { name: 'Restore from a file' });

// The page opens Today and reloads itself; a hash change alone fires no load event
async function restore(page: Page) {
  const reloaded = page.waitForEvent('load');
  await preview(page).getByRole('button', { name: 'Restore', exact: true }).click();
  await reloaded;
  await expectToday(page);
}

async function clearAndReload(page: Page) {
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start a plan' })).toBeVisible();
}

test.describe('restore', () => {
  test('an export restored without a plan brings everything back', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');
    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
    await seedRun(page);
    const saved = await exportText(page);

    await clearAndReload(page);
    await page.goto('/#/settings/data');
    await pickFile(page, saved);
    await expect(preview(page)).toContainText('Spring 10K');
    await expect(preview(page)).toContainText('1 added');
    await restore(page);

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const first = JSON.parse(saved);
    expect(first.runs).toHaveLength(1);
    expect(first.runs[0].track).toEqual(run.track);
    expect(first.fitness).toHaveLength(1);
    expect(first.missing).toEqual([]);
    const second = JSON.parse(await exportText(page));
    expect({ ...second, exportedAt: first.exportedAt }).toEqual(first);
  });

  test('a restore from Settings moves the plan here to Past plans', async ({ page }) => {
    await createRacePlan(page);
    const saved = await exportText(page);
    await clearAndReload(page);
    await createBasePlan(page);

    await page.goto('/#/settings/data');
    await pickFile(page, saved);
    await expect(preview(page)).toContainText('Spring 10K');
    await expect(preview(page)).toContainText(/Base plan.* moves to Past plans/);
    await restore(page);

    await page.goto('/#/plan');
    await expect(page.getByText(/^Spring 10K,/)).toBeVisible();
    await openFromPlan(page, 'Your plans');
    const past = page.getByRole('region', { name: 'Past' }).getByRole('link');
    await expect(past).toHaveCount(1);
    await expect(past).toContainText('Base plan');
  });

  test('a file that is not an export is refused and changes nothing', async ({ page }) => {
    await createRacePlan(page);
    const before = await storedData(page);
    await page.goto('/#/settings/data');

    await pickFile(page, '{"name":"something else"}');

    await expect(page.getByRole('status')).toHaveText("This isn't a Plan Says Run export.");
    await expect(preview(page)).toHaveCount(0);
    expect(await storedData(page)).toEqual(before);
  });

  test('a file too big for the browser is refused whole and changes nothing', async ({ page }) => {
    await createRacePlan(page);
    await seedRun(page);
    const data = JSON.parse(await exportText(page));
    const track = Array.from({ length: TRACK_POINTS }, (_, i) => ({
      t: (i + 1) * 5,
      d: (i + 1) * 15.25,
      hr: 150,
    }));
    const elapsedS = TRACK_POINTS * 5;
    const long = {
      ...run,
      distanceM: TRACK_POINTS * 15.25,
      movingS: elapsedS,
      elapsedS,
      bests: [],
    };
    const runs = Array.from({ length: TOO_MANY_RUNS }, (_, i) => ({
      ...long,
      id: `long-run-${i}`,
      track,
    }));
    const before = await storedData(page);

    await pickFile(page, JSON.stringify({ ...data, runs }));
    await expect(preview(page)).toContainText(`${TOO_MANY_RUNS} added`);
    await preview(page).getByRole('button', { name: 'Restore', exact: true }).click();

    await expect(page.getByRole('status')).toHaveText(
      "This file is too big for this browser's storage. Restore it on an iPhone.",
    );
    await expect(preview(page)).toHaveCount(0);
    expect(await storedData(page)).toEqual(before);
  });

  test('after a restore, Back goes past the page it was made from', async ({ page }) => {
    await createRacePlan(page);
    const saved = await exportText(page);
    await page.goto('/#/today');
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('link', { name: /^Your data/ }).click();
    await pickFile(page, saved);
    await restore(page);

    // Today took the place of Your data, so Back lands on Settings
    await page.goBack();
    await expect(page).toHaveURL(/#\/settings\?/);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });
});
