/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { generatePlan, summarize } from '@plansays/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  FitnessEntry,
  HrSetting,
  IsoDate,
  Plan,
  PlanRequest,
  RunRecord,
} from '@plansays/engine';
import { textFor } from '@plansays/text';
import { emptyDocument, newChainState, rebuildNext } from '@plansays/training';
import type { ArchivedPlan, HistoryEntry } from '@plansays/training';
import type { CoachData } from './data.js';

const request = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
) as PlanRequest;

const source = { bundleId: 'com.apple.health' };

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

export const ENGLISH = textFor('en');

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

// The data as the tests think of it; a plan without a given next gets the follower the app builds
export type Fixture = {
  today?: IsoDate;
  unit?: DistanceUnit;
  plan?: Plan;
  history?: readonly HistoryEntry[];
  next?: Plan;
  waiting?: readonly string[];
  pastPlans?: readonly ArchivedPlan[];
  runs?: readonly RunRecord[];
  activities?: readonly ActivityRecord[];
  fitness?: readonly FitnessEntry[];
  hr?: HrSetting;
  healthBirthDate?: IsoDate;
};

export function coachData(f: Fixture): CoachData {
  const unit = f.unit ?? 'km';
  const runs = f.runs ?? [];
  const chain = (plan: Plan) => {
    const state = newChainState(plan, 'plan-1');
    const built =
      f.next === undefined
        ? rebuildNext(state, unit)
        : { ...state, next: { plan: f.next, lined: true, id: 'plan-2' } };
    return { ...built, current: { plan, history: f.history ?? [] } };
  };
  return {
    doc: {
      ...emptyDocument,
      ...(f.plan && { chain: chain(f.plan) }),
      pastPlans: f.pastPlans ?? [],
      fitness: f.fitness ?? [],
      runs: runs.map(summarize),
      activities: f.activities ?? [],
      unit,
      hr: f.hr ?? {},
    },
    today: f.today ?? TODAY,
    waiting: f.waiting ?? [],
    tracks: new Map(runs.map((r) => [r.id, r.track])),
    ...(f.healthBirthDate !== undefined && { healthBirthDate: f.healthBirthDate }),
  };
}

export const noPlanData = (overrides: Fixture = {}): CoachData => coachData(overrides);

// Starts on Wed 23 Dec 2026, so the lead-in is week 0 until Sun 27 Dec and week 1 starts on Mon 28 Dec
export const midweekPlan = (): Plan => {
  if (request.kind !== 'race') throw new Error('expected a race');
  return generatePlan({
    ...request,
    startDate: '2026-12-23',
    race: { ...request.race, date: '2027-01-31' },
  });
};

export const raceData = (overrides: Fixture = {}): CoachData =>
  coachData({ plan: generatePlan(request), runs: RUNS, activities: ACTIVITIES, ...overrides });
