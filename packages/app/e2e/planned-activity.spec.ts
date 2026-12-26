import { readFileSync } from 'node:fs';
import { generatePlan } from '@plansays/engine';
import type { Session } from '@plansays/engine';
import { backToPlan, expectLastChange, openAllWeeks, pickWeek, storedPlan, tab } from './helpers';
import { expect, test } from './test';

// The benchmark plan on the Tuesday of its first week. A hard 3 h hike on the Sunday before the
// long run of week 3 (Monday 7 December) moves that long run to Tuesday
const TODAY = '2026-11-24';
const HIKE_DAY = '2026-12-06';
const MOVED_TO = '2026-12-08';

const request = JSON.parse(
  readFileSync(
    new URL('../../../packages/engine/fixtures/benchmark.json', import.meta.url),
    'utf8',
  ),
);

test.describe('planned activity', () => {
  test('a hike before a long run moves the long run, then is removed', async ({ page }) => {
    const plan = generatePlan(request);
    await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
    await page.addInitScript((items) => {
      for (const [key, value] of Object.entries(items))
        localStorage.setItem(key, JSON.stringify(value));
    }, storedPlan(plan));
    const sessions = () =>
      page.evaluate(() => {
        const { plan } = JSON.parse(localStorage.getItem('plansays.plan') ?? '{}');
        return plan.weeks.flatMap((w: { sessions: unknown[] }) => w.sessions) as Session[];
      });
    const longRun = (all: Session[]) =>
      all.find((s) => s.kind === 'run' && s.templateId.startsWith('long') && s.date >= HIKE_DAY);

    await page.goto(`/#/today?date=${HIKE_DAY}`);
    await page.getByRole('button', { name: 'Add an activity' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add an activity' });
    await expect(sheet.getByLabel('Activity')).toHaveValue('hike');
    await expect(sheet.getByLabel('Date')).toHaveValue(HIKE_DAY);
    await sheet.getByLabel('Time in minutes').fill('180');
    await sheet.getByRole('button', { name: 'Hard' }).click();
    await sheet.getByRole('button', { name: 'Preview change' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview.getByRole('heading', { name: 'Add hike' })).toBeVisible();
    await expect(preview).toContainText('Hike');
    await expect(preview).toContainText('Long run');
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    const after = await sessions();
    expect(after.find((s) => s.kind === 'activity')?.date).toBe(HIKE_DAY);
    expect(longRun(after)?.date).toBe(MOVED_TO);
    await expect(page.getByRole('heading', { level: 2, name: 'Hike' })).toBeVisible();

    await tab(page, 'Plan').click();
    await openAllWeeks(page);
    await expect(page.getByText('Moved for your hike')).toBeVisible();
    await backToPlan(page);
    await expectLastChange(page, /^Add hike/);
    await pickWeek(page, 2);

    await page.getByRole('link', { name: /, Hike, Planned · hard, 3 h$/ }).click();
    await page.getByRole('button', { name: /^Remove hike/ }).click();
    const removal = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(removal.getByRole('heading', { name: 'Remove hike' })).toBeVisible();
    await removal.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`#/today\\?date=${HIKE_DAY}$`));
    expect((await sessions()).some((s) => s.kind === 'activity')).toBe(false);
    expect(longRun(await sessions())?.date).toBe(MOVED_TO);
  });
});
