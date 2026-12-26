import type { Page } from '@playwright/test';
import { runPanel } from '../e2e/helpers';
import { expect } from './test';

type Stored = {
  readonly id: string;
  readonly kind: string;
  readonly date: string;
};

// What the pages of the example need to open
export type Example = {
  readonly todayRun: string;
  readonly oldestRun: string;
  readonly intervalRun: string; // a recorded run with paced reps
  readonly baseWorkout: string; // a session of the finished base plan
};

export const note = (page: Page) => page.getByRole('region', { name: 'This is a demo' });
export const startPlan = (page: Page) => page.getByRole('button', { name: 'Start a plan' });
export const demoGroup = (page: Page) => page.getByRole('region', { name: 'Demo', exact: true });

const stored = (page: Page, key: string): Promise<unknown> =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);

export const marker = (page: Page) =>
  stored(page, 'plansays-demo') as Promise<{ day: string; build: string }>;

export async function openExample(page: Page) {
  await page.goto('/');
  await expect(runPanel(page)).toBeVisible();
}

export async function readExample(page: Page): Promise<Example> {
  type StoredPlan = { plan: { weeks: { sessions: Stored[] }[] } };
  const { day } = await marker(page);
  const current = (await stored(page, 'plansays.plan')) as StoredPlan;
  const base = (await stored(page, 'plansays.archive.demo-base')) as StoredPlan;
  const runs = (await stored(page, 'plansays.runSummaries')) as (Stored & {
    planned?: { reps: { kph?: number }[] };
  })[];
  const sessions = ({ plan }: StoredPlan) => plan.weeks.flatMap((week) => week.sessions);
  const isRun = ({ kind }: Stored) => kind === 'run';
  const idOf = (found: Stored | undefined) => {
    if (!found) throw new Error('The example lacks a session or a run');
    return found.id;
  };
  return {
    todayRun: idOf(sessions(current).find((s) => isRun(s) && s.date === day)),
    oldestRun: idOf([...runs].sort((a, b) => a.date.localeCompare(b.date))[0]),
    intervalRun: idOf(runs.find((r) => r.planned?.reps.some((rep) => rep.kph !== undefined))),
    baseWorkout: idOf(sessions(base).find(isRun)),
  };
}
