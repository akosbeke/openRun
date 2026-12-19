import { createRacePlan, historyEntries, isoDaysFromToday, tab } from './helpers';
import { expect, test } from './test';

type Stored = {
  kind: string;
  templateId?: string;
  date: string;
  type?: string;
  why: { code: string }[];
};

test.describe('planned activity', () => {
  test('a hike before a long run moves the long run, then is removed', async ({ page }) => {
    await createRacePlan(page);
    // A week out, so every day of its week is still free to move it to
    const weekOut = isoDaysFromToday(7);
    const sessions = () =>
      page.evaluate(() => {
        const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
        return plan.weeks.flatMap((w: { sessions: unknown[] }) => w.sessions) as Stored[];
      });
    const long = (await sessions()).find(
      (s) => s.kind === 'run' && s.templateId?.startsWith('long') && s.date > weekOut,
    );
    if (!long) throw new Error('The plan has no long run more than a week out');
    const eve = new Date(`${long.date}T12:00:00Z`);
    eve.setUTCDate(eve.getUTCDate() - 1);
    const hikeDay = eve.toISOString().slice(0, 10);

    await page.goto(`/#/today?date=${hikeDay}`);
    await page.getByRole('button', { name: 'Add an activity' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add an activity' });
    await expect(sheet.getByLabel('Activity')).toHaveValue('hike');
    await expect(sheet.getByLabel('Date')).toHaveValue(hikeDay);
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
    const hike = after.find((s) => s.kind === 'activity' && s.date === hikeDay);
    expect(hike?.type).toBe('hike');
    // A move swaps the runs of two days, so the long run is found by its kind, not its id
    const moved = after.find(
      (s) => s.templateId === long.templateId && s.why.some((r) => r.code === 'MOVED_FOR_ACTIVITY'),
    );
    if (!moved) throw new Error('The long run did not move for the hike');
    expect(moved.date).not.toBe(long.date);
    // The day's panel, or a row under its run
    await expect(page.getByRole('link', { name: /Hike/ }).first()).toBeVisible();

    await tab(page, 'Plan').click();
    await expect(page.getByText('Moved for your hike').first()).toBeVisible();
    await expect(historyEntries(page).first()).toHaveText(/^Add hike/);

    await page.getByRole('link', { name: /, Hike, Planned · hard, 3 h, / }).click();
    await page.getByRole('button', { name: /^Remove hike/ }).click();
    const removal = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(removal.getByRole('heading', { name: 'Remove hike' })).toBeVisible();
    await removal.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`#/today\\?date=${hikeDay}$`));
    expect((await sessions()).some((s) => s.kind === 'activity')).toBe(false);
  });
});
