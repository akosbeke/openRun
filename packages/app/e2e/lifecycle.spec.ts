import { readFileSync } from 'node:fs';
import { generatePlan, moveSession } from '@plansays/engine';
import type { PlanRequest } from '@plansays/engine';
import type { Page } from '@playwright/test';
import { createRacePlan, expectStill, expectToday, openFromPlan, storedPlan } from './helpers';
import { expect, test } from './test';

// The day after the stored plan's race, as a Date at noon
async function dayAfterRace(page: Page): Promise<{ raceDate: string; after: Date }> {
  const raceDate = await page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('plansays.plan') ?? '{}');
    return plan.request.race.date as string;
  });
  const after = new Date(`${raceDate}T12:00:00`);
  after.setDate(after.getDate() + 1);
  return { raceDate, after };
}

async function openAfterRace(page: Page) {
  await createRacePlan(page);
  const { after } = await dayAfterRace(page);
  await page.clock.setFixedTime(after);
  await page.goto('/#/today');
  await page.reload();
}

test.describe('plan lifecycle', () => {
  test('after race day Today shows the recovery', async ({ page }) => {
    await openAfterRace(page);

    await expectToday(page);
    await page.goto('/#/plan');
    await expect(page.getByText(/^Recovery plan,/)).toBeVisible();
    await openFromPlan(page, 'Your plans');
    await expect(page.getByRole('region', { name: 'Past' })).toBeVisible();
  });

  test('a past plan opens read-only', async ({ page }) => {
    await openAfterRace(page);
    await page.goto('/#/plan');

    await expect(page.getByRole('button', { name: 'More ways to adjust' })).toBeVisible();
    await openFromPlan(page, 'Your plans');
    const past = page.getByRole('region', { name: 'Past' });
    await expect(past).toBeVisible();
    await past.getByRole('link').first().click();

    await expect(page).toHaveURL(/#\/past\//);
    await expect(page.getByRole('heading', { level: 1, name: 'Spring 10K' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'More ways to adjust' })).toHaveCount(0);
  });

  test('the next plan is built after a session was moved out of its weeks', async ({ page }) => {
    const request = (name: string): PlanRequest =>
      JSON.parse(
        readFileSync(
          new URL(`../../../packages/engine/fixtures/${name}.json`, import.meta.url),
          'utf8',
        ),
      );
    // Easy running until a half marathon plan starts on 4 January, with that week's Sunday run moved before it
    const { proposed } = moveSession(
      generatePlan(request('baseOpenEnded')),
      '2027-01-10-run-1',
      '2027-01-02',
    );
    const stored = storedPlan(proposed);
    const lined = { ...request('half205Hilly'), startDate: '2027-01-04' };
    await page.clock.setFixedTime(new Date('2026-12-31T12:00:00'));
    await page.addInitScript(
      (items) => {
        if (localStorage.getItem('plansays.plan') !== null) return;
        for (const [key, value] of Object.entries(items))
          localStorage.setItem(key, JSON.stringify(value));
      },
      { ...stored, 'plansays.plan': { ...stored['plansays.plan'], lined } },
    );
    await page.goto('/#/plans');
    const next = page.getByRole('region', { name: 'Next' });
    await expect(next.getByRole('link', { name: /starts 4 Jan/ })).toBeVisible();
    await expect(next.getByRole('status')).toHaveCount(0);

    // Its own run of that Sunday opens, not the moved one
    await next.getByRole('link', { name: /starts 4 Jan/ }).click();
    await page.locator('a[href*="2027-01-10-run-2"]').first().click();
    await expectStill(page);
    await expect(page.getByText(/10 Jan/).first()).toBeVisible();
  });
});
