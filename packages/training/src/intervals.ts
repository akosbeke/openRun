import { INTERVALS_DAYS, logFor, plannedId, runsAhead } from '@plansays/engine';
import type { IsoDate, RunSession } from '@plansays/engine';
import type { ChainState } from './plan.js';

// Tells the workouts the app made in intervals.icu from all others
export const INTERVALS_ID_PREFIX = 'plansays:';

// externalId: `plansays:${plan id}/${planned id}`, the same when the next plan becomes current
export type IntervalsRun = {
  readonly externalId: string;
  readonly run: RunSession;
  readonly done: boolean;
};

// The runs to have in intervals.icu, without those skipped or done before their day
export function intervalsRuns(chain: ChainState, today: IsoDate): IntervalsRun[] {
  const { current, currentId, next } = chain;
  const plans = [current.plan, ...(next ? [next.plan] : [])];
  return runsAhead(plans, today, INTERVALS_DAYS).flatMap(({ plan, run }) => {
    const status = logFor(plan, run.id)?.status;
    const done = status === 'done';
    if (status === 'skipped' || (done && run.date > today)) return [];
    const planId = next && plan === next.plan ? next.id : currentId;
    return [{ externalId: `${INTERVALS_ID_PREFIX}${planId}/${plannedId(run)}`, run, done }];
  });
}

export interface IntervalsWorkout {
  readonly externalId: string;
  readonly date: IsoDate;
  readonly name: string;
  readonly description: string;
  readonly done: boolean; // it may keep its workout, but gets none any more
}

// An event of the runner's intervals.icu calendar, their own ones included
export interface IntervalsEvent {
  readonly id: number;
  readonly externalId?: string;
  readonly date: IsoDate;
  readonly name?: string;
  readonly description?: string;
  readonly type?: string; // the sport, such as Run
}

export interface IntervalsChanges {
  readonly add: readonly IntervalsWorkout[];
  readonly change: readonly { readonly id: number; readonly workout: IntervalsWorkout }[];
  readonly remove: readonly number[]; // event ids
}

// Line ends and trailing spaces can come back another way, which is no change
const plain = (s = ''): string =>
  s
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();

const isSame = (event: IntervalsEvent, workout: IntervalsWorkout): boolean =>
  event.type === 'Run' &&
  event.date === workout.date &&
  plain(event.name) === plain(workout.name) &&
  plain(event.description) === plain(workout.description);

// What makes the calendar hold the wanted workouts, each once. Only the app's own from today on are
// changed or removed. found: the events from today to well past the last wanted day, as a runner can
// have moved one there
export function intervalsChanges(
  wanted: readonly IntervalsWorkout[],
  found: readonly IntervalsEvent[],
  today: IsoDate,
): IntervalsChanges {
  const ours = found.filter(
    (e) => e.externalId?.startsWith(INTERVALS_ID_PREFIX) === true && e.date >= today,
  );
  const add: IntervalsWorkout[] = [];
  const change: { id: number; workout: IntervalsWorkout }[] = [];
  const kept = new Set<IntervalsEvent>();
  for (const workout of wanted) {
    const there = ours.filter((e) => e.externalId === workout.externalId);
    if (workout.done) {
      const event = there.find((e) => e.date === workout.date);
      if (event) kept.add(event);
      continue;
    }
    const same = there.find((e) => isSame(e, workout));
    const event = same ?? there[0];
    if (event === undefined) {
      add.push(workout);
      continue;
    }
    kept.add(event);
    if (same === undefined) change.push({ id: event.id, workout });
  }
  return { add, change, remove: ours.filter((e) => !kept.has(e)).map((e) => e.id) };
}
