import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test.describe('export', () => {
  test('Export everything downloads the plan as JSON', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Export everything/ }).click();
    const file = await download;

    expect(file.suggestedFilename()).toMatch(/^openrun-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(await readFile(await file.path(), 'utf8'));
    expect(data.format).toBe('openrun-export');
    expect(data.training.plan.request.kind).toBe('race');
    await expect(page.getByRole('button', { name: /^Export everything JSON/ })).toBeEnabled();
  });

  test('Export runs downloads the runs as CSV', async ({ page }) => {
    await createRacePlan(page);
    await page.goto('/#/settings');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Export runs/ }).click();
    const file = await download;

    expect(file.suggestedFilename()).toMatch(/^openrun-runs-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await readFile(await file.path(), 'utf8');
    expect(text.split(/\r?\n/)[0]).toBe(
      '﻿id,date,start,end,app,location,distance_m,moving_s,elapsed_s,avg_pace_s_per_km,avg_hr,max_hr,effort,session_name',
    );
  });
});
