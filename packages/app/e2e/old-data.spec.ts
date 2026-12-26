import type { Page } from '@playwright/test';
import { expectStep } from './helpers';
import { expect, test } from './test';
import { DATA } from './textFit';

// What a phone of the test versions held, which stored no format
const OLD = {
  'plansays.plan': JSON.stringify({ version: 2, plan: { weeks: [] }, history: [] }),
  'plansays.runSummaries': JSON.stringify([{ id: 'run-1', distanceM: 5000 }]),
  'plansays.track.run-1': '[]',
  'plansays.unit': 'mi',
  'other.app': 'kept',
};

const stored = (page: Page) => page.evaluate(() => ({ ...localStorage }) as Record<string, string>);
const title = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'This data is from an earlier Plan Says Run' });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Delete my data' });

test('data of a test version stays until the runner deletes it, and setup opens after', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate((items) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
  }, OLD);
  await page.reload();

  await expect(title(page)).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete and set up again' }).click();
  await sheet(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await stored(page)).toEqual(OLD);

  await page.reload();
  await expect(title(page)).toBeVisible();
  expect(await stored(page)).toEqual(OLD);

  await page.getByRole('button', { name: 'Delete and set up again' }).click();
  await sheet(page).getByRole('button', { name: 'Delete everything' }).click();
  await expect(title(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Start a plan' }).click();
  await expectStep(page, 'kind');
  const kept = await stored(page);
  expect(kept).toMatchObject({ 'plansays.format': '7', 'other.app': 'kept' });
  for (const key of [
    'plansays.plan',
    'plansays.runSummaries',
    'plansays.track.run-1',
    'plansays.unit',
  ])
    expect(kept).not.toHaveProperty([key]);
});

// The app was called openRun up to version 1.0.1
test('data of version 1.0.1 opens, and is stored under the new names from then on', async ({
  page,
}) => {
  const values = Object.entries({
    ...DATA,
    'plansays.theme': 'dark',
    'plansays.language': 'de',
  }).map(
    ([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)] as const,
  );
  await page.goto('/');
  await page.evaluate((items) => {
    localStorage.clear();
    for (const [key, value] of items) {
      localStorage.setItem(key.replace('plansays', 'openrun'), value);
    }
  }, values);
  await page.reload();

  await expect(page.getByRole('navigation')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  const now = await stored(page);
  expect(Object.keys(now).filter((key) => key.startsWith('openrun'))).toEqual([]);
  expect(JSON.parse(now['plansays.plan'] ?? '{}')).toMatchObject({
    plan: { request: DATA['plansays.plan'].plan.request },
  });
});
