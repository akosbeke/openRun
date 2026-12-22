import { readFileSync } from 'node:fs';
import { checkRunRecord, generatePlan, summarize } from '@openrun/engine';
import type { RunSession } from '@openrun/engine';
import { textFor } from '@openrun/text';
import type { Page } from '@playwright/test';
import { runPanel, tab } from './helpers';
import fixture from '../src/test/fixtures/run.json' with { type: 'json' };
import { expect, test } from './test';

const text = textFor('en');

// The Saturday of a week whose runs are all still open
const TODAY = '2026-12-12';
const RUN_DAY = '2026-12-11';

test.use({ timezoneId: 'Europe/Berlin' });

const benchmark = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
);
const plan = generatePlan({
  ...benchmark,
  startDate: '2026-11-23',
  race: { ...benchmark.race, date: '2027-01-24' },
  fitness: {
    ...benchmark.fitness,
    results: [{ distanceM: 10000, timeS: 3120, date: '2026-11-15' }],
  },
});

function sessionOf(templateId: string): RunSession {
  const session = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.templateId === templateId && s.date >= '2026-12-07');
  if (session?.kind !== 'run') throw new Error(`The plan has no ${templateId}`);
  return session;
}
const easy = sessionOf('easy');
const tempo = sessionOf('tempo-continuous');

// A run of another app, a day after the tempo: no planned session and no recorded steps
const run = {
  ...fixture,
  planned: undefined,
  id: 'run-other-app',
  source: { bundleId: 'com.example.runner', app: 'Runner' },
  date: RUN_DAY,
  start: `${RUN_DAY}T07:00:00.000Z`,
  end: `${RUN_DAY}T07:28:30.000Z`,
};

async function seed(page: Page, location: 'outdoor' | 'indoor' = 'outdoor', date = RUN_DAY) {
  const record = {
    ...run,
    location,
    date,
    start: `${date}T07:00:00.000Z`,
    end: `${date}T07:28:30.000Z`,
  };
  const { track, ...summary } = record;
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));
  // Only once, so a reload keeps what the test changed
  await page.addInitScript(
    (items) => {
      if (localStorage.getItem('openrun.plan') !== null) return;
      for (const [key, value] of Object.entries(items))
        localStorage.setItem(key, JSON.stringify(value));
    },
    {
      'openrun.plan': { version: 1, plan, history: [] },
      'openrun.runSummaries': [{ ...summary, ...summarize(checkRunRecord(record)) }],
      [`openrun.track.${run.id}`]: track,
    },
  );
}

const heading = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name, exact: true });

async function openRun(page: Page) {
  await page.goto('/');
  await tab(page, 'Activity').click();
  await page.locator(`a[href^="#/run/${run.id}"]`).first().click();
  await expect(heading(page, 'Run')).toBeVisible();
}

test.describe('linking a run', () => {
  test('links a run of another day from its page, and unlinks it', async ({ page }) => {
    await seed(page);
    await openRun(page);

    await page.getByRole('button', { name: 'Link to a planned run' }).click();
    const sheet = page.getByRole('dialog', { name: 'Link to a planned run' });
    // The sizes look as in the session page's sheet, not as the figures of an activity page
    await expect(sheet.locator('.row-value').first()).toHaveCSS('font-weight', '400');
    await sheet.getByRole('button', { name: /^Easy run/ }).click();
    await expect(sheet).toBeHidden();
    await expect(heading(page, 'Easy run')).toBeVisible();
    const unlink = page.getByRole('button', { name: 'Unlink from Easy run' });
    await expect(unlink).toBeVisible();

    await page.reload();
    await expect(unlink).toBeVisible();
    await expect(page.getByRole('button', { name: 'Link to a planned run' })).toHaveCount(0);

    // The session is done on the day of the run
    await page.goto(`/#/today?date=${RUN_DAY}`);
    await expect(runPanel(page)).toContainText('Easy run');
    await runPanel(page).click();
    await expect(page.getByText('Done · outdoors · effort 6')).toBeVisible();
    await page.getByRole('link', { name: 'View run' }).click();

    await unlink.click();
    const confirm = page.getByRole('dialog', { name: 'Unlink this run?' });
    await expect(confirm).toContainText('Easy run will be open again. The run stays in Activity.');
    await confirm.getByRole('button', { name: 'Unlink' }).click();
    await expect(confirm).toBeHidden();
    await expect(heading(page, 'Run')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Link to a planned run' })).toBeVisible();

    // It stays on its new day
    await page.goto(`/#/today?date=${RUN_DAY}`);
    await runPanel(page).click();
    await expect(page.getByRole('button', { name: 'Log run' })).toBeVisible();
    await expect(page.getByText(/^Done/)).toHaveCount(0);
  });

  test('links a run from Today on the day it was made', async ({ page }) => {
    await seed(page, 'outdoor', tempo.date);
    await page.goto(`/#/today?date=${tempo.date}`);
    await page.getByRole('button', { name: /^Link a run/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Link a run' });
    await sheet.getByRole('list').getByRole('button').click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: /^Link a run/ })).toHaveCount(0);

    // The other app kept no reps, so their paces are given by hand
    await runPanel(page).click();
    await page.getByRole('button', { name: 'Edit' }).click();
    const log = page.getByRole('dialog', { name: 'Log run' });
    await log.getByRole('switch', { name: 'Add your rep paces' }).click();
    const rep = log.getByRole('group', { name: 'Rep 1' });
    await expect(rep).toContainText('/km');
    await rep.getByLabel('Faster').click();
    await expect(rep).toContainText('−0:0');
    await page.screenshot({ path: test.info().outputPath('rep-paces.png') });
    await log.getByRole('button', { name: 'Save' }).click();
    await expect(log).toBeHidden();
    await expect(page.getByRole('link', { name: 'View run' })).toBeVisible();
  });

  test('links a run from the planned session, which follows it to its day', async ({ page }) => {
    await seed(page);
    await page.goto(`/#/today?date=${easy.date}`);
    await runPanel(page).click();
    await expect(page.getByText('Tue 8 Dec 2026')).toBeVisible();

    await page.getByRole('button', { name: 'Link a run' }).click();
    const sheet = page.getByRole('dialog', { name: 'Link a run' });
    await sheet.getByRole('button', { name: /11 Dec/ }).click();
    await expect(sheet).toBeHidden();

    await expect(page.getByText('Fri 11 Dec 2026')).toBeVisible();
    await expect(page.getByText('Done · outdoors · effort 6')).toBeVisible();
    await expect(page.getByRole('link', { name: 'View run' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Link a run' })).toHaveCount(0);

    await page.reload();
    await expect(page.getByText('Fri 11 Dec 2026')).toBeVisible();
    await expect(page.getByText('Done · outdoors · effort 6')).toBeVisible();

    await page.getByRole('link', { name: 'Back to Today' }).click();
    await expect(page).toHaveURL(/#\/today/);
    await expect(page.getByRole('group', { name: 'Week' })).toBeVisible();
  });

  test('asks for the speeds of an indoor run before it links', async ({ page }) => {
    await seed(page, 'indoor');
    await openRun(page);
    const link = page.getByRole('button', { name: 'Link to a planned run' });
    const pick = () =>
      page
        .getByRole('dialog', { name: 'Link to a planned run' })
        .getByRole('button', { name: new RegExp(`^${text.runName(tempo.nameId)}`) })
        .click();
    const speeds = page.getByRole('dialog', { name: text.runName(tempo.nameId) });

    // Cancel links nothing
    await link.click();
    await pick();
    await expect(speeds.getByText('Fri 11 Dec')).toBeVisible();
    await speeds.getByRole('button', { name: 'Cancel' }).click();
    await expect(speeds).toBeHidden();
    await expect(link).toBeVisible();

    await link.click();
    await pick();
    await expect(
      speeds.getByRole('group', { name: 'Effort' }).getByRole('button', { name: '6' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await speeds.getByRole('group', { name: 'Rep 1' }).getByLabel('Faster').click();
    await speeds.getByRole('button', { name: 'Save' }).click();
    await expect(speeds).toBeHidden();

    await page.reload();
    await expect(heading(page, text.runName(tempo.nameId))).toBeVisible();
    await expect(
      page.getByRole('button', { name: `Unlink from ${text.runName(tempo.nameId)}` }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Plan vs actual' })).toBeVisible();
    await page.goto(`/#/today?date=${RUN_DAY}`);
    await runPanel(page).click();
    await expect(page.getByText('Done · treadmill · effort 6')).toBeVisible();
  });
});
