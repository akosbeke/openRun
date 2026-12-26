import { readFile } from 'node:fs/promises';
import { createRacePlan } from './helpers';
import run from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';

test.describe('export', () => {
  test('Export everything downloads the plan as JSON', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings/data');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Export everything/ }).click();
    const file = await download;

    expect(file.suggestedFilename()).toMatch(/^plan-says-run-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(await readFile(await file.path(), 'utf8'));
    expect(data.format).toBe('plansays-export');
    expect(data.training.plan.request.kind).toBe('race');
    await expect(page.getByRole('button', { name: /^Export everything JSON/ })).toBeEnabled();
  });

  test('Export runs downloads the runs as CSV', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings/data');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Export runs/ }).click();
    const file = await download;

    expect(file.suggestedFilename()).toMatch(/^plan-says-run-runs-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await readFile(await file.path(), 'utf8');
    expect(text.split(/\r?\n/)[0]).toBe(
      '﻿id,date,start,end,app,location,distance_m,moving_s,elapsed_s,avg_pace_s_per_km,avg_hr,max_hr,effort,session_name,ascent_m,descent_m',
    );
  });

  test('exports a stored run with its track, and nothing missing', async ({ page }) => {
    await createRacePlan(page);
    await page.addInitScript((record) => {
      const { track, ...summary } = record;
      localStorage.setItem(`plansays.track.${record.id}`, JSON.stringify(track));
      localStorage.setItem(
        'plansays.runSummaries',
        JSON.stringify([{ ...summary, hasTrack: true, bests: [] }]),
      );
    }, run);
    await page.goto('/');
    await page.goto('/#/settings/data');

    const exported = async (name: RegExp) => {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name }).click();
      return readFile(await (await download).path(), 'utf8');
    };
    const data = JSON.parse(await exported(/^Export everything/));
    expect(data.runs).toEqual([{ ...run, bests: [] }]);
    expect(data.missing).toEqual([]);
    expect(data.appVersion).toMatch(/^\d+\.\d+\.\d+(\+[0-9a-f]{8})?$/);

    const rows = (await exported(/^Export runs/)).trimEnd().split('\r\n');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain(`${run.id},${run.date},`);
    await expect(page.getByRole('status')).toHaveText('');
  });
});
