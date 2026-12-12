import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createRacePlan } from './helpers';

type Quality = { id: string; date: string };

// Quality runs with paced steps, oldest first, read from the stored plan
async function pacedQualityRuns(page: Page): Promise<Quality[]> {
  return page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
    const sessions = plan.weeks.flatMap((w: { sessions: unknown[] }) => w.sessions);
    return sessions
      .filter(
        (s: { kind: string; quality: boolean; templateId: string; blocks: unknown }) =>
          s.kind === 'run' &&
          s.quality &&
          s.templateId !== 'time-trial-5k' &&
          JSON.stringify(s.blocks).includes('"pace"'),
      )
      .map((s: Quality) => ({ id: s.id, date: s.date }));
  });
}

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
    const card = page.locator('.pace-suggestion');
    await expect(card).toContainText(
      /Your last sessions look easier than planned\. Update paces to VDOT \d+\.\d\?/,
    );
    await card.getByRole('button', { name: 'Review' }).click();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.goto(`/#/plan?date=${second.date}`);
    const fitness = page.locator('.stat', { hasText: 'Fitness today' });
    await expect(fitness).toContainText('from your training');
    await expect(page.locator('.history-label')).toHaveText('Update paces from training');

    await page.goto(`/#/insights?date=${second.date}`);
    // Accepting starts a new window today
    const day = Number(second.date.slice(8));
    await expect(page.getByRole('status')).toHaveText(
      new RegExp(`^No paced treadmill runs since ${day} [A-Z][a-z]{2}$`),
    );

    await page.goto(`/#/plan?date=${second.date}`);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.history-label')).toHaveCount(0);
    await expect(page.locator('.stat', { hasText: 'Fitness today' })).not.toContainText(
      'from your training',
    );

    await page.goto(`/#/today?date=${second.date}`);
    await expect(page.locator('.pace-suggestion')).toBeVisible();
    for (const run of [first, second]) {
      await page.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
      await expect(page.getByText('Done · treadmill · effort 4')).toBeVisible();
    }
  });
});
