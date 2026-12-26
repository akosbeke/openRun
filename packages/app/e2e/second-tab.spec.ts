import { createRacePlan, pacedQualityRuns } from './helpers';
import { expect, test } from './test';

test('a change in one tab stays when another open tab changes something', async ({
  page,
  context,
}) => {
  await createRacePlan(page);
  const [first, second] = await pacedQualityRuns(page);
  if (!first || !second) throw new Error('The plan has fewer than two paced quality runs');
  const other = await context.newPage();
  const tabs = [
    { tab: page, run: first },
    { tab: other, run: second },
  ];
  for (const { tab, run } of tabs) {
    await tab.clock.setFixedTime(new Date(`${second.date}T12:00:00`));
    await tab.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
    await tab.reload();
    await expect(tab.getByRole('button', { name: 'Log run' })).toBeVisible();
  }

  let loads = 0;
  for (const { tab } of tabs) tab.on('load', () => loads++);
  for (const [i, { tab }] of tabs.entries()) {
    await tab.getByRole('button', { name: 'Log run' }).click();
    const sheet = tab.getByRole('dialog', { name: 'Log run' });
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    // The other tab loads what was saved
    await expect.poll(() => loads).toBe(i + 1);
  }

  const logged = await page.evaluate(() => {
    const { plan } = JSON.parse(localStorage.getItem('plansays.plan') ?? '{}');
    return plan.log.map((l: { sessionId: string }) => l.sessionId);
  });
  expect(logged.sort()).toEqual([first.id, second.id].sort());
  // The tabs don't keep each other loading
  await page.waitForTimeout(1000);
  expect(loads).toBe(2);
});
