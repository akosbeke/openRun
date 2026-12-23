import { createRacePlan, historyEntries, isoDaysFromToday, pacedQualityRuns } from './helpers';
import { expect, test } from './test';

const slowestPace = (page: import('@playwright/test').Page, id: string) =>
  page.evaluate((runId) => {
    const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
    const sessions = plan.weeks.flatMap((w: { sessions: unknown[] }) => w.sessions);
    const run = sessions.find((s: { id: string }) => s.id === runId);
    const steps = [run.warmup, ...run.blocks.flatMap((b: { steps: unknown[] }) => b.steps)];
    return Math.max(
      ...steps.map(
        (s: { target: { pace?: { slow: number } } } | undefined) => s?.target.pace?.slow ?? 0,
      ),
    );
  }, id);

test.describe('hot day', () => {
  test('a paced run is eased for 30 °C through the preview', async ({ page }) => {
    await createRacePlan(page);
    const today = isoDaysFromToday(0);
    const run = (await pacedQualityRuns(page)).find((r) => r.date >= today);
    if (!run) throw new Error('The plan has no upcoming paced quality run');
    const before = await slowestPace(page, run.id);
    await page.goto(`/#/workout/${encodeURIComponent(run.id)}`);

    await page.getByRole('button', { name: 'More' }).click();
    await page
      .getByRole('dialog', { name: 'Change this session' })
      .getByRole('button', { name: /^Hot day/ })
      .click();
    const sheet = page.getByRole('dialog', { name: /^Hot (today|on )/ });
    await sheet.getByLabel('Temperature in °C').fill('30');
    await sheet.getByRole('button', { name: 'Preview' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText(/Hot (today|on .+): 30\s°C/);
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText(/Paces eased by [\d.]+% for 30\s°C heat\./)).toBeVisible();
    expect(await slowestPace(page, run.id)).toBeGreaterThan(before);
    await page.goto('/#/plan');
    await expect(historyEntries(page)).toHaveText(/^Hot /);
  });
});

test.describe('at altitude', () => {
  test('a paced run in a stay at 2000 m is eased through the preview', async ({ page }) => {
    await createRacePlan(page);
    const today = isoDaysFromToday(0);
    // Not a rep session: reps keep their sea-level speed at altitude
    const slowed = new Set(['cruise-1k', 'cruise-2k', 'tempo-continuous', 'tempo-split']);
    const templates = await page.evaluate(() => {
      const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
      return plan.weeks
        .flatMap((w: { sessions: unknown[] }) => w.sessions)
        .map((s: { id: string; templateId?: string }): [string, string | undefined] => [
          s.id,
          s.templateId,
        ]);
    });
    const byId = new Map<string, string | undefined>(templates);
    const run = (await pacedQualityRuns(page)).find(
      (r) => r.date >= today && slowed.has(byId.get(r.id) ?? ''),
    );
    if (!run) throw new Error('The plan has no upcoming threshold run with paces');
    const before = await slowestPace(page, run.id);

    await page.goto('/#/plan');
    await page.getByRole('button', { name: 'Adjust plan' }).click();
    await page
      .getByRole('dialog', { name: 'Adjust your plan' })
      .getByRole('button', { name: /^At altitude/ })
      .click();
    const sheet = page.getByRole('dialog', { name: 'At altitude' });
    // The stay starts on the run's day, which can be weeks out
    const last = new Date(`${run.date}T00:00:00Z`);
    last.setUTCDate(last.getUTCDate() + 6);
    await sheet.getByLabel('From').fill(run.date);
    await sheet.getByLabel('To').fill(last.toISOString().slice(0, 10));
    await sheet.getByLabel('Elevation in m').fill('2000');
    await sheet.getByRole('button', { name: 'Preview' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText(/At 2,000\sm /);
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await page.goto(`/#/workout/${encodeURIComponent(run.id)}`);
    await expect(page.getByText(/Paces eased by 6% for 2,000\sm altitude\./)).toBeVisible();
    await expect.poll(() => slowestPace(page, run.id)).toBeGreaterThan(before);
  });
});
