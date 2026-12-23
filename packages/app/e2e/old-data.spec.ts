import type { Page } from '@playwright/test';
import { expectStep } from './helpers';
import { expect, test } from './test';

// What a phone of the test versions held, which stored no format
const OLD = {
  'openrun.plan': JSON.stringify({ version: 2, plan: { weeks: [] }, history: [] }),
  'openrun.runSummaries': JSON.stringify([{ id: 'run-1', distanceM: 5000 }]),
  'openrun.track.run-1': '[]',
  'openrun.unit': 'mi',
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
  expect(kept).toMatchObject({ 'openrun.format': '5', 'other.app': 'kept' });
  for (const key of ['openrun.plan', 'openrun.runSummaries', 'openrun.track.run-1', 'openrun.unit'])
    expect(kept).not.toHaveProperty([key]);
});
