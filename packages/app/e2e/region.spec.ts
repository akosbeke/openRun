import type { Page } from '@playwright/test';
import {
  chooseKind,
  cont,
  createPlan,
  expectStep,
  expectToday,
  fitness,
  isoDaysFromToday,
  runPanel,
  start,
  strengthOff,
  style,
  week,
  you,
} from './helpers';
import { expect, test } from './test';

// English, with the numbers of Germany
test.use({ locale: 'en-DE' });

// The first planned run whose length in km has a decimal
const unevenRun = (page: Page): Promise<{ id: string; date: string; km: string }> =>
  page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('plansays.plan') ?? '{}');
    const run = plan.weeks
      .flatMap((w: { sessions: unknown[] }) => w.sessions)
      .find(
        (s: { kind: string; estimatedDistanceM?: number }) =>
          s.kind === 'run' && Math.round((s.estimatedDistanceM ?? 0) / 100) % 10 !== 0,
      );
    if (!run) throw new Error('No run has a length with a decimal');
    const { id, date, estimatedDistanceM } = run;
    return { id, date, km: (estimatedDistanceM / 1000).toFixed(1).replace('.', ',') };
  });

async function expectCommas(page: Page) {
  const text = await page.locator('main').innerText();
  expect(text).toMatch(/\d,\d/);
  expect(text).not.toMatch(/\d\.\d/);
}

test('numbers have the decimal comma of the region, typed and shown', async ({ page }) => {
  await chooseKind(page, 'Train for a race');
  await expectStep(page, 'race');
  await page.getByLabel('Date', { exact: true }).fill(isoDaysFromToday(84));
  await page.getByRole('button', { name: 'Custom' }).click();
  const distance = page.getByLabel('Distance in km');
  const next = page.getByRole('button', { name: 'Continue' });
  await distance.fill('12,');
  await expect(page.getByText('Write the distance as')).toBeHidden();
  // Leaves the field; the message must not move the button away before the mouse is up
  const flat = page.getByRole('group', { name: 'Course' }).getByRole('button', { name: 'Flat' });
  await flat.click({ position: { x: 20, y: 4 } });
  await expect(flat).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Write the distance as 5 or 7,5.')).toBeVisible();
  await expect(next).toBeDisabled();
  await distance.fill('12,5');
  await expect(page.getByText('Write the distance as')).toBeHidden();
  await cont(page);
  await page.goBack();
  await expect(distance).toHaveValue('12,5');
  await cont(page);
  await you(page);
  await week(page);
  await fitness(page);
  await start(page);
  await strengthOff(page);
  await style(page);
  await expect(page.getByRole('heading', { level: 1, name: '12,5 km race' })).toBeVisible();
  await createPlan(page);
  await expectToday(page);

  const run = await unevenRun(page);
  await page.goto(`/#/today?date=${run.date}`);
  await expect(runPanel(page)).toContainText(`${run.km} km`);
  await expectCommas(page);

  await page.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
  await page.getByRole('button', { name: 'Treadmill' }).click();
  await expect(page.getByRole('region', { name: 'Steps' })).toContainText(/\d,\d\skm\/h/);
  await expectCommas(page);
});
