import {
  addActivity,
  addTuneUp,
  countsForPaceCheck,
  followOn,
  generatePlan,
  logSession,
  pacedReps,
  repeatWeek,
} from '@plansays/engine';
import type { IsoDate, Plan, PlannedActivity, RunSession } from '@plansays/engine';
import { FIXTURES } from '../lib/planSource';
import type { FixtureId } from '../lib/planSource';

export const fixturePlans = Object.fromEntries(
  FIXTURES.map((f) => [f.id, generatePlan(f.request)]),
) as Record<FixtureId, Plan>;

export const milesPlan = (): Plan =>
  generatePlan({ ...fixturePlans.benchmark.request, unit: 'mi' });

// The benchmark race plan and the recovery that follows it
export const raceChain = (): { race: Plan; recovery: Plan } => {
  const race = fixturePlans.benchmark;
  return { race, recovery: generatePlan(followOn(race)) };
};

// Logs the first run on or after a day
export const withRunLoggedFrom = (plan: Plan, from: IsoDate): Plan => {
  const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date >= from);
  if (run === undefined) throw new Error(`no run from ${from}`);
  return logSession(
    plan,
    { sessionId: run.id, date: run.date, status: 'done', effort: 3 },
    run.date,
  );
};

export const withTuneUp = (
  plan: Plan,
  race: Parameters<typeof addTuneUp>[1],
  today = '2026-12-11',
): Plan => addTuneUp(plan, race, today).proposed;

export const withActivity = (
  plan: Plan,
  activity: PlannedActivity,
  today: IsoDate = activity.date,
): Plan => addActivity(plan, activity, today).proposed;

// Logs the first counted sessions on a treadmill at the planned speeds, one per effort
export function withTreadmillLogs(
  plan: Plan,
  efforts: readonly number[],
): { plan: Plan; today: IsoDate } {
  const runs = plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is RunSession => s.kind === 'run' && countsForPaceCheck(s))
    .slice(0, efforts.length);
  const last = runs.at(-1);
  if (last === undefined || runs.length < efforts.length) throw new Error('too few counted runs');
  const logged = runs.reduce(
    (acc, s, i) =>
      logSession(
        acc,
        {
          sessionId: s.id,
          date: s.date,
          status: 'done',
          where: 'treadmill',
          effort: efforts[i] ?? 6,
          repKph: pacedReps(s, 'km').map((r) => r.plannedKph),
        },
        last.date,
      ),
    plan,
  );
  return { plan: logged, today: last.date };
}

// The benchmark as an unnamed 15 km race, which the engine names in km
export const customRacePlan = (): Plan => {
  const { request } = fixturePlans.benchmark;
  if (request.kind !== 'race') throw new Error('benchmark is a race');
  return generatePlan({
    ...request,
    race: { ...request.race, distance: { customM: 15_000 } },
  });
};

// A plan by distance with its second week repeated. The app only repeats weeks of plans by time
export const repeatedWeekPlan = (): Plan => {
  const plan = repeatWeek(fixturePlans.runWalkFirstTimer, 2).proposed;
  return { ...plan, profile: { ...plan.profile, planBy: 'distance' } };
};

// The plan of a training summary, for a race with this name
export const planNamed = (name: string) => {
  const { request } = fixturePlans.benchmark;
  if (request.kind !== 'race') throw new Error('The benchmark is a race plan');
  return { request: { ...request, race: { ...request.race, name } }, unit: 'km' as const };
};
