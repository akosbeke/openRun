import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };

test.describe('Activity', () => {
  test('lists a run, sets zones from the run screen and deletes the run', async ({ page }) => {
    await createRacePlan(page);

    // Seed once: a reload after the delete must not bring the run back
    await page.addInitScript((record) => {
      if (localStorage.getItem('openrun.runSummaries') !== null) return;
      const { track, ...summary } = record;
      localStorage.setItem(`openrun.track.${record.id}`, JSON.stringify(track));
      localStorage.setItem(
        'openrun.runSummaries',
        JSON.stringify([{ ...summary, hasTrack: true, bests: [] }]),
      );
    }, run);
    await page.goto('/');

    await page.getByRole('link', { name: 'Activity' }).click();
    await page.getByRole('link', { name: /Tempo 2-1-1/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tempo 2-1-1' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Plan vs actual' })).toBeVisible();
    await expect(page.getByRole('row', { name: /^Rep 1/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Splits' })).toBeVisible();

    const setMax = page.getByRole('link', { name: 'Set your max heart rate' });
    await expect(setMax).toBeVisible();
    await setMax.click();
    await expect(page).toHaveURL(/#\/zones/);
    await page.getByLabel('Max heart rate').fill('198');
    await page.getByRole('link', { name: 'Run', exact: true }).click();

    await expect(
      page.getByRole('img', {
        name: /^Zone 1 \d+ percent, Zone 2 \d+ percent, Zone 3 \d+ percent, Zone 4 \d+ percent, Zone 5 \d+ percent$/,
      }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit zones' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete run' }).click();
    await page
      .getByRole('dialog', { name: 'Delete this run?' })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();

    await expect(page).toHaveURL(/#\/activity/);
    await expect(page.getByText('No runs yet.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Tempo 2-1-1/ })).toHaveCount(0);

    expect(
      await page.evaluate((id) => localStorage.getItem(`openrun.track.${id}`), run.id),
    ).toBeNull();

    await page.reload();
    await expect(page.getByText('No runs yet.')).toBeVisible();
  });
});
