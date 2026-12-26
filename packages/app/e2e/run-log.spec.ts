import { countsForPaceCheck, pacedReps } from '@plansays/engine';
import type { Plan, RunSession } from '@plansays/engine';
import type { Page } from '@playwright/test';
import {
  backToPlan,
  createRacePlan,
  expectLastChange,
  expectStill,
  openFromPlan,
  pacedQualityRuns,
  undoOnlyChange,
} from './helpers';
import type { Quality } from './helpers';
import { expect, test } from './test';

async function logTreadmillRun(page: Page, run: Quality, raiseRep: boolean) {
  await page.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
  await page.getByRole('button', { name: 'Log run' }).click();
  const sheet = page.getByRole('dialog', { name: 'Log run' });
  await sheet.getByRole('button', { name: 'Treadmill' }).click();
  if (raiseRep) await sheet.getByRole('group', { name: 'Rep 1' }).getByLabel('Faster').click();
  await sheet.getByRole('group', { name: 'Effort' }).getByRole('button', { name: '4' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Done · treadmill · effort 4')).toBeVisible();
}

test.describe('run log and pace check', () => {
  test('two easy logged sessions suggest faster paces, accepted and undone', async ({ page }) => {
    await createRacePlan(page);
    const [first, second] = await pacedQualityRuns(page);
    if (!first || !second) throw new Error('The plan has fewer than two paced quality runs');

    // Two sessions are past, the plan still has weeks left
    await page.clock.setFixedTime(new Date(`${second.date}T12:00:00`));
    await page.goto('/');

    await logTreadmillRun(page, first, true);
    await logTreadmillRun(page, second, false);

    await page.goto(`/#/today?date=${second.date}`);
    const card = page.getByRole('region', { name: 'Pace suggestion' });
    await expect(card).toContainText(
      /Your last sessions look easier than planned\. Update paces to VDOT \d+\.\d\?/,
    );
    await card.getByRole('button', { name: 'Review' }).click();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.goto(`/#/plan?date=${second.date}`);
    await expectLastChange(page, /^Update paces from training/);
    await openFromPlan(page, 'Paces and zones');
    const fitness = page.getByRole('link', { name: /^Fitness today/ });
    await expect(fitness).toContainText('from your training');

    await fitness.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pace check');
    // Accepting starts a new window today
    const day = Number(second.date.slice(8));
    await expect(page.getByRole('status')).toHaveText(
      new RegExp(`^No paced runs since ${day} [A-Z][a-z]{2}$`),
    );

    const long = page
      .getByRole('group', { name: 'Sessions' })
      .getByRole('button', { name: 'Long', exact: true });
    await long.click();
    await expect(long).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('None logged yet.')).toBeVisible();

    await page.getByRole('link', { name: 'Back to Paces and zones', exact: true }).click();
    await expect(page).toHaveURL(/#\/paces/);
    await expectStill(page);
    await backToPlan(page);
    await undoOnlyChange(page);
    await openFromPlan(page, 'Paces and zones');
    await expect(page.getByRole('link', { name: /^Fitness today/ })).not.toContainText(
      'from your training',
    );

    await page.goto(`/#/today?date=${second.date}`);
    await expect(page.getByRole('region', { name: 'Pace suggestion' })).toBeVisible();
    for (const run of [first, second]) {
      await page.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
      await expect(page.getByText('Done · treadmill · effort 4')).toBeVisible();
    }
  });

  test('the pace check opens on the newest session', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await createRacePlan(page);
    // Every paced run of the plan, logged on target
    const stored = await page.evaluate(() => localStorage.getItem('plansays.plan') ?? '{}');
    const data = JSON.parse(stored) as { plan: Plan };
    const log = data.plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run' && countsForPaceCheck(s))
      .map((r) => ({
        sessionId: r.id,
        date: r.date,
        status: 'done',
        where: 'treadmill',
        effort: 5,
        repKph: pacedReps(r, 'km').map((rep) => rep.plannedKph),
      }));
    const lastDate = log.at(-1)?.date;
    const seeded = JSON.stringify({ ...data, plan: { ...data.plan, log } });
    await page.evaluate((text) => localStorage.setItem('plansays.plan', text), seeded);
    expect(lastDate).toBeDefined();
    await page.clock.setFixedTime(new Date(`${lastDate}T12:00:00`));
    await page.goto('/#/insights');
    await page.reload();

    const chart = page.locator('.pace-chart');
    const atNewest = async () => {
      const columns = page.getByTestId('pace-column');
      const last = await columns.last().boundingBox();
      const box = await chart.boundingBox();
      if (!last || !box) throw new Error('The chart is not drawn');
      return last.x + last.width <= box.x + box.width + 1;
    };
    await expect(chart).toBeVisible();
    expect(await chart.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect.poll(atNewest).toBe(true);

    await page
      .getByRole('group', { name: 'Sessions' })
      .getByRole('button', { name: 'Long' })
      .click();
    await expect(chart).toBeVisible();
    await expect.poll(atNewest).toBe(true);
    await page
      .getByRole('group', { name: 'Sessions' })
      .getByRole('button', { name: 'Speed' })
      .click();
    await expect.poll(atNewest).toBe(true);

    await chart.evaluate((el) => {
      el.scrollLeft = 0;
    });
    await page.waitForTimeout(300);
    expect(await chart.evaluate((el) => el.scrollLeft)).toBe(0);
  });
});
