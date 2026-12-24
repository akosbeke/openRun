import { readFileSync } from 'node:fs';
import { generatePlan } from '@plansays/engine';
import type { Page } from '@playwright/test';
import { expectStill, historyEntries, storedPlan, tab } from './helpers';
import { expect, test } from './test';

// The easy run on the Tuesday of week 3 moves to the strength day after it
const TODAY = '2026-12-08';
const RUN = `${TODAY}-run-1`;

const plan = generatePlan(
  JSON.parse(
    readFileSync(
      new URL('../../../packages/engine/fixtures/benchmark.json', import.meta.url),
      'utf8',
    ),
  ),
);

async function openOption(page: Page, name: RegExp) {
  await page.getByRole('button', { name: 'More' }).click();
  await page
    .getByRole('dialog', { name: 'Change this session' })
    .getByRole('button', { name })
    .click();
}

test('a start time is kept over a reload and a move, until it is removed', async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
  await page.addInitScript((items) => {
    if (localStorage.getItem('openrun.plan') !== null) return;
    for (const [key, value] of Object.entries(items))
      localStorage.setItem(key, JSON.stringify(value));
  }, storedPlan(plan));
  await page.goto(`/#/workout/${RUN}`);
  await expect(page.getByText('Tue 8 Dec 2026', { exact: true })).toBeVisible();

  await openOption(page, /^Start time/);
  const sheet = page.getByRole('dialog', { name: 'Start time' });
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByLabel('Time').fill('18:00');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Tue 8 Dec 2026 · 18:00')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Tue 8 Dec 2026 · 18:00')).toBeVisible();

  await openOption(page, /^Move to another day/);
  await page
    .getByRole('dialog', { name: 'Move to another day' })
    .getByRole('button', { name: /^Wednesday 9 Dec/ })
    .click();
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('Wed 9 Dec 2026 · 18:00')).toBeVisible();
  await expectStill(page);

  await page.goto('/#/today?date=2026-12-09');
  await expect(page.getByText('Easy · 18:00')).toBeVisible();
  await tab(page, 'Plan').click();
  await expect(historyEntries(page)).toHaveText([/^Move Easy run/]);
  await page
    .getByRole('link', { name: /^Wednesday 9 December, Easy run, .*18:00, planned$/ })
    .click();

  await openOption(page, /^Start time 18:00/);
  await page.getByRole('button', { name: 'Remove the time' }).click();
  await expect(page.getByText('Wed 9 Dec 2026', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Wed 9 Dec 2026', { exact: true })).toBeVisible();
});
