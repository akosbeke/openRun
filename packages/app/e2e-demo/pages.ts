import { readFile } from 'node:fs/promises';
import type { Text } from '@plansays/text';
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Route } from '../src/lib/route';
import type { Example } from './helpers';

type DemoPage =
  | {
      readonly hash: (example: Example) => string;
      // What is only there with the example's data
      readonly shows: (page: Page, text: Text, example: Example) => readonly Locator[];
      // What the page shows without it
      readonly empty: (page: Page, text: Text) => readonly Locator[];
      readonly check?: (page: Page, text: Text) => Promise<void>;
    }
  | { readonly exempt: string };

const link = (page: Page, hash: string) => page.locator(`#root a[href*="#/${hash}"]`).first();
const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

// Every page of the app. A new one fails the type check until it is here. When it needs data to show
// anything, src/demo/example.ts has to give it some
export const PAGES = {
  today: {
    hash: () => '/today',
    shows: (page, _, { todayRun }) => [
      link(page, `workout/${todayRun}`).getByRole('heading', { level: 2 }),
    ],
    empty: (page, { plan }) => [page.getByText(plan.none.title)],
  },
  plan: {
    hash: () => '/plan',
    shows: (page, _, { todayRun }) => [
      link(page, `workout/${todayRun}`),
      link(page, 'plans'),
      link(page, 'paces'),
    ],
    empty: (page, { plan }) => [page.getByText(plan.none.title)],
  },
  weeks: {
    hash: () => '/weeks',
    shows: (page, { plan }, { todayRun }) => [
      page.getByText(plan.allWeeks.sub),
      link(page, `workout/${todayRun}`),
    ],
    empty: () => [],
  },
  plans: {
    hash: () => '/plans',
    shows: (page) => [link(page, 'plan'), link(page, 'next'), link(page, 'past/demo-base')],
    empty: () => [],
  },
  paces: {
    hash: () => '/paces',
    shows: (page, { plan }) => [
      link(page, 'insights'),
      panel(page, plan.details.paceZones),
      panel(page, plan.details.hrZones),
    ],
    empty: (page, { plan }) => [page.getByText(plan.details.noPaces)],
  },
  // The example is a plan as it was made, with nothing to undo
  changes: {
    hash: () => '/changes',
    shows: (page, { plan }) => [page.getByText(plan.changes.none)],
    empty: () => [],
  },
  insights: {
    hash: () => '/insights',
    shows: (page, { progress }) => [
      page.getByRole('group', { name: progress.paceCheck.chart }).getByRole('img').first(),
    ],
    empty: (page, { progress }) => [
      page.getByText(progress.paceCheck.noneLogged),
      page.getByText(progress.paceCheck.byEffort),
    ],
  },
  activity: {
    hash: () => '/activity',
    shows: (page, { progress }) => [
      panel(page, progress.allTime),
      panel(page, progress.recent).locator('a[href*="#/run/"]').first(),
      link(page, 'records'),
      link(page, 'fitness'),
    ],
    empty: (page, { progress }) => [page.getByText(progress.noRuns)],
  },
  activities: {
    hash: () => '/activities',
    shows: (page, { plan }, { oldestRun }) => [
      // Activity lists only the latest
      link(page, `run/${oldestRun}`),
      page.getByText(plan.session.kicker.strength, { exact: true }).first(),
    ],
    empty: (page, { progress }) => [page.getByText(progress.noRuns)],
  },
  fitness: {
    hash: () => '/fitness',
    shows: (page) => [page.locator('.fitness-chart-line')],
    empty: (page, { progress }) => [page.getByText(progress.fitness.none)],
  },
  records: {
    hash: () => '/records',
    shows: (page) => [link(page, 'run/')],
    // The longest run has these words without a run
    empty: (page, { progress }) => [
      page.getByText(progress.noRuns),
      page.getByText(progress.records.pending),
    ],
  },
  zones: {
    hash: () => '/zones',
    shows: (page, { settings }) => [panel(page, settings.zones.table).getByRole('table')],
    empty: (page, { settings }) => [page.getByLabel(settings.zones.birthDate)],
  },
  settings: {
    hash: () => '/settings',
    shows: (page, { demo, settings }) => [
      page.getByText(demo.note.text),
      page.getByText(settings.zonesRow.from.set),
    ],
    empty: (page, { demo, settings }) => [
      page.getByText(demo.group.noPlan),
      page.getByText(settings.zonesRow.notSet),
    ],
  },
  settingsCalendar: { exempt: 'Only on the iPhone; a browser shows Settings instead' },
  settingsGarmin: { exempt: 'Only on the iPhone; a browser shows Settings instead' },
  settingsServer: { exempt: 'Only on the iPhone; a browser shows Settings instead' },
  settingsDeveloper: { exempt: 'The demo build leaves it out' },
  settingsData: {
    hash: () => '/settings/data',
    shows: () => [],
    empty: () => [],
    // The page looks the same without data, so the export shows that there is some
    check: async (page, { data }) => {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: new RegExp(`^${data.exports.json.title}`) }).click();
      const { runs, missing } = JSON.parse(await readFile(await (await download).path(), 'utf8'));
      expect(runs.length).toBeGreaterThan(0);
      expect(missing).toEqual([]);
    },
  },
  run: {
    hash: ({ intervalRun }) => `/run/${intervalRun}`,
    shows: (page, { progress: { run } }) => [
      panel(page, run.reps.heading),
      panel(page, run.splits.heading),
      panel(page, run.heartRate.heading).getByRole('img'),
      panel(page, run.zones.heading),
    ],
    empty: (page, { progress: { run } }) => [
      page.getByText(run.missing),
      page.getByText(run.trackUnreadable),
      page.getByText(run.zones.setUp),
    ],
  },
  workout: {
    hash: ({ todayRun }) => `/workout/${todayRun}`,
    shows: (page, { plan }) => [
      panel(page, plan.session.page.steps).getByRole('listitem').first(),
      page.getByRole('button', { name: plan.session.logRun }),
    ],
    empty: (page, { plan }) => [page.getByText(plan.session.page.notInPlan)],
  },
  next: {
    hash: () => '/next',
    shows: (page) => [link(page, 'past/next/workout/')],
    empty: (page, { plan }) => [page.getByText(plan.next.missing)],
  },
  past: {
    hash: () => '/past/demo-base',
    shows: (page, { plan }) => [
      page.getByText(plan.past.outcome.completed),
      link(page, 'past/demo-base/workout/'),
    ],
    empty: (page, { plan }) => [
      page.getByText(plan.past.missing),
      page.getByText(plan.past.notRead),
    ],
  },
  pastWorkout: {
    hash: ({ baseWorkout }) => `/past/demo-base/workout/${baseWorkout}`,
    shows: (page, { plan }) => [
      panel(page, plan.session.page.steps).getByRole('listitem').first(),
      link(page, 'run/'),
    ],
    empty: (page, { plan }) => [
      page.getByText(plan.session.page.notInPastPlan),
      page.getByText(plan.past.missing),
    ],
  },
  setup: {
    hash: () => '/setup',
    // The first question needs no data
    shows: (page, { setup }) => [page.getByRole('heading', { name: setup.step.kind.title })],
    empty: () => [],
  },
} satisfies Record<Route['name'], DemoPage>;
