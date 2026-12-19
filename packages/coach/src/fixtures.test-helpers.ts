/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { generatePlan } from '@openrun/engine';
import type { ActivityRecord, PlanRequest, RunRecord } from '@openrun/engine';
import type { CoachData } from './data.js';

const request = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
) as PlanRequest;

const source = { bundleId: 'com.apple.health', app: 'Health' };

// Week 3 of the benchmark plan runs Mon 7 Dec to Sun 13 Dec 2026
export const TODAY = '2026-12-09';

const run = (id: string, date: string, distanceM: number, movingS: number): RunRecord => ({
  id,
  source,
  start: `${date}T07:00:00Z`,
  end: `${date}T08:00:00Z`,
  date,
  location: 'outdoor',
  distanceM,
  movingS,
  elapsedS: movingS + 60,
  track: [
    { t: 0, d: 0 },
    { t: movingS, d: distanceM },
  ],
});

export const RUNS: readonly RunRecord[] = [
  run('run-2', '2026-12-08', 6000, 1980),
  run('run-1', '2026-12-07', 10000, 3600),
];

export const ACTIVITIES: readonly ActivityRecord[] = [
  {
    id: 'activity-1',
    source,
    start: '2026-12-06T09:00:00Z',
    end: '2026-12-06T12:00:00Z',
    date: '2026-12-06',
    type: 'hike',
    durationS: 10000,
    distanceM: 12000,
    ascentM: 600,
  },
];

export const noPlanData = (overrides: Partial<CoachData> = {}): CoachData => ({
  today: TODAY,
  unit: 'km',
  history: [],
  waiting: [],
  pastPlans: [],
  runs: [],
  activities: [],
  fitness: [],
  hr: {},
  ...overrides,
});

export const raceData = (overrides: Partial<CoachData> = {}): CoachData =>
  noPlanData({
    plan: generatePlan(request),
    runs: RUNS,
    activities: ACTIVITIES,
    ...overrides,
  });
