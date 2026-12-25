import { readFileSync } from 'node:fs';
import { generatePlan, moveSession } from '@plansays/engine';
import type { PlanRequest } from '@plansays/engine';
import type { Page } from '@playwright/test';
import { createRacePlan, expectStill, expectToday, openFromPlan, storedPlan } from './helpers';
import { expect, test } from './test';

// The day after the stored plan's race, as a Date at noon
async function dayAfterRace(page: Page): Promise<{ raceDate: string; after: Date }> {
  const raceDate = await page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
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

  test('a moved session that keeps the next plan from being built can be moved back', async ({
    page,
  }) => {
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
        if (localStorage.getItem('openrun.plan') !== null) return;
        for (const [key, value] of Object.entries(items))
          localStorage.setItem(key, JSON.stringify(value));
      },
      { ...stored, 'openrun.plan': { ...stored['openrun.plan'], lined } },
    );
    await page.goto('/#/plans');
    const next = page.getByRole('region', { name: 'Next' });
    await expect(next.getByRole('status')).toHaveText(
      "Your next plan couldn't be built. You moved a session out of the weeks your next plan replaces. Move it back first.",
    );

    await page.goto('/#/workout/2027-01-02-run-1');
    await expectStill(page);
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: /^Move to another day/ }).click();
    await page.getByRole('button', { name: /^Sunday 10 Jan/ }).click();
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.goto('/#/plans');
    await expect(next.getByRole('link', { name: /starts 4 Jan/ })).toBeVisible();
    await expect(next.getByRole('status')).toHaveCount(0);
  });
});
