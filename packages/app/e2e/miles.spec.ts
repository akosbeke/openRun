import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  chooseUnit,
  createRacePlan,
  expectStill,
  historyEntries,
  pacedQualityRuns,
} from './helpers';

const MILE_M = 1609.344;

type Easy = { id: string; date: string; miles: number };

async function storedUnit(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem('openrun.unit'));
}

// The easy runs of the stored plan, oldest first
async function easyRuns(page: Page): Promise<Easy[]> {
  const runs = await page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
    return plan.weeks
      .flatMap((w: { sessions: unknown[] }) => w.sessions)
      .filter((s: { kind: string; templateId: string }) => s.templateId === 'easy')
      .map((s: { id: string; date: string; estimatedDistanceM: number }) => ({
        id: s.id,
        date: s.date,
        metres: s.estimatedDistanceM,
      }));
  });
  return runs.map((r: { id: string; date: string; metres: number }) => ({
    id: r.id,
    date: r.date,
    miles: r.metres / MILE_M,
  }));
}

const inHalfMiles = (miles: number) => Math.abs(miles * 2 - Math.round(miles * 2)) < 0.001;

async function expectMilesOnly(page: Page, unit: 'mi' | 'mph') {
  const body = page.locator('body');
  await expect.poll(() => body.innerText()).toMatch(new RegExp(`\\b${unit}\\b`));
  expect(await body.innerText()).not.toMatch(/\bkm\b/);
}

test.describe('miles', () => {
  test('a plan set up in miles is shown and logged in miles', async ({ page }) => {
    await createRacePlan(page, 'miles');
    await expectMilesOnly(page, 'mi');
    await page.getByRole('link', { name: 'Plan', exact: true }).click();
    await expect(page).toHaveURL(/#\/plan/);
    // Today is on screen until Plan has moved in, and Plan would see the clock change below
    await expectStill(page);
    await expectMilesOnly(page, 'mi');

    const [run] = await pacedQualityRuns(page);
    if (!run) throw new Error('The plan has no paced quality run');
    await page.clock.setFixedTime(new Date(`${run.date}T12:00:00`));
    await page.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
    await page.reload();
    await expectMilesOnly(page, 'mi');

    await page.getByRole('button', { name: 'Log run' }).click();
    const sheet = page.getByRole('dialog', { name: 'Log run' });
    await sheet.getByRole('button', { name: 'Treadmill' }).click();
    const rep = sheet.getByRole('group', { name: 'Rep 1' });
    const speed = rep.locator('.log-rep-speed');
    await expect(speed).toHaveText(/^\d+\.\d mph$/);
    const planned = parseFloat(await speed.innerText());
    await rep.getByLabel('Faster').click();
    await expect(speed).toHaveText(`${(planned + 0.1).toFixed(1)} mph`);
    await expect(rep.locator('.log-rep-delta')).toHaveText('+0.1');
    await expectMilesOnly(page, 'mph');
    await sheet.getByRole('group', { name: 'Effort' }).getByRole('button', { name: '4' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('Done · treadmill · effort 4')).toBeVisible();

    const storedLog = () =>
      page.evaluate(() => {
        const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
        return plan.log?.[0];
      });
    await expect.poll(storedLog).toMatchObject({ sessionId: run.id, repUnit: 'mi' });
    // Stored in km/h, unrounded
    expect((await storedLog()).repKph[0]).toBeCloseTo(((planned + 0.1) * MILE_M) / 1000, 6);
  });

  test('a km plan is re-planned in miles and the change undone', async ({ page }) => {
    await createRacePlan(page);
    const before = (await easyRuns(page)).filter((r) => !inHalfMiles(r.miles)).at(-1);
    if (!before) throw new Error('Every easy run of the km plan is already in half miles');
    const laterRun = async () => (await easyRuns(page)).find((r) => r.id === before.id)?.miles;
    const heading = page.getByRole('heading', { level: 1 });
    const openRun = () =>
      page.goto(`/#/workout/${encodeURIComponent(before.id)}?date=${before.date}`);

    await page.goto('/#/settings');
    await chooseUnit(page, 'miles');
    const sheet = page.getByRole('dialog', { name: 'Plan in miles too?' });
    await sheet.getByRole('button', { name: 'Preview change' }).click();
    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText(/Plan in miles: from \d{1,2} [A-Z][a-z]{2}/);
    await preview.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await expect.poll(async () => inHalfMiles((await laterRun()) ?? NaN)).toBe(true);
    await expect.poll(() => storedUnit(page)).toBe('mi');
    await openRun();
    await expect(heading).toHaveText(/(?<![\d.])\d+(\.5)? mi\b/);

    await page.goto('/#/plan');
    await expect(historyEntries(page)).toHaveText(/^Plan in miles: from /);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(historyEntries(page)).toHaveCount(0);
    await expect.poll(laterRun).toBe(before.miles);

    await page.reload();
    await expectMilesOnly(page, 'mi');
    await openRun();
    const miles = String(Number(before.miles.toFixed(1))).replace('.', '\\.');
    await expect(heading).toHaveText(new RegExp(`(?<![\\d.])${miles} mi\\b`));
    await page.goto('/#/settings');
    await expect(
      page.getByRole('button', { name: 'Your plan is still in km Change' }),
    ).toBeVisible();
  });
});
