import { homeWeek } from './acrossweeks.js';
import { easeOff, goAway, isLongRun } from './adjust.js';
import { checkPlan, isLoaded } from './checks.js';
import { addDays, mondayOf, WEEKDAYS } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { RUNNERS } from './fixtures/runners.js';
import { runsOf } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { countsForPaceCheck, logSession } from './log.js';
import { deepEqual, moveDays, moveSession, plannedId, recalibrate } from './operations.js';
import { runDaysOn, styleOn, unitOn } from './records.js';
import { changeStyle } from './restyle.js';
import { changeUnit } from './reunit.js';
import { shortenLimits, shortenSession } from './shorten.js';
import type { IsoDate, Plan, Proposal, RunDays, RunSession, Session, Week } from './types.js';
import { undoPlan } from './undo.js';

// Every SAMPLE-th move of a plan, so the file stays fast while every operation sees every plan
const SAMPLE = 3;

interface Move {
  readonly name: string;
  readonly plan: Plan;
  readonly moved: Plan;
  // The run before the move, and on its new day
  readonly planned: RunSession;
  readonly run: RunSession;
  // The earlier and the later of the two weeks
  readonly weeks: readonly [Week, Week];
}

const sessionsOf = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const idsOf = (p: Plan): string[] => sessionsOf(p).map(plannedId);
const runCount = (p: Plan): number => p.weeks.flatMap(runsOf).length;
const strengthCount = (p: Plan): number =>
  sessionsOf(p).filter((s) => s.kind === 'strength').length;

// Refused with a problem the runner can read gives undefined; anything else is a bug
function attempt(fn: () => Proposal): Plan | undefined {
  try {
    return fn().proposed;
  } catch (e) {
    if (e instanceof InvalidRequestError && e.problem) return undefined;
    throw e;
  }
}

function movesOf(name: string, plan: Plan): Move[] {
  return plan.weeks.slice(1).flatMap((later, i): Move[] => {
    const earlier = plan.weeks[i] as Week;
    const sunday = addDays(later.startDate, -1);
    const to = (run: RunSession | undefined, date: IsoDate): Move[] => {
      if (!run || !moveDays(plan, run.id).includes(date)) return [];
      const moved = moveSession(plan, run.id, date).proposed;
      const there = moved.weeks.flatMap(runsOf).find((s) => plannedId(s) === run.id);
      if (!there) throw new Error(`${run.id} is lost by its move`);
      return [
        {
          name: `${name}: ${run.id} to ${date}`,
          plan,
          moved,
          planned: run,
          run: there,
          weeks: [earlier, later],
        },
      ];
    };
    return [
      ...to(runsOf(later).find(isLongRun), sunday),
      ...to(runsOf(earlier).at(-1), later.startDate),
    ];
  });
}

const sampledMoves = Object.entries(RUNNERS).map(([name, request]): [string, Move[]] => [
  name,
  movesOf(name, generatePlan(request)).filter((_, i) => i % SAMPLE === 0),
]);

const daysWith = (p: Plan, from: IsoDate, change: (days: RunDays) => Partial<RunDays>): RunDays => {
  const days = runDaysOn(p, from);
  return { ...days, ...change(days) };
};

type Change = (p: Plan, from: IsoDate) => Proposal;

const newDays =
  (change: (days: RunDays) => Partial<RunDays>): Change =>
  (p, from) =>
    changeDays(p, { from, days: daysWith(p, from, change) }, from);

// Changes that make the weeks from a Monday on again
const lasting: [string, Change][] = [
  [
    'changeDays, one run more',
    newDays(({ runsPerWeek }) => ({
      availableDays: [...WEEKDAYS],
      runsPerWeek: Math.min(runsPerWeek + 1, 7),
    })),
  ],
  ['changeDays, one run fewer', newDays(({ runsPerWeek }) => ({ runsPerWeek: runsPerWeek - 1 }))],
  [
    'changeDays, another long run day',
    newDays(({ availableDays, longRunDay }) => ({
      longRunDay: availableDays.find((d) => d !== longRunDay) ?? longRunDay,
    })),
  ],
  [
    'changeStyle',
    (p, from) => {
      const { volume, difficulty } = styleOn(p, from);
      const style = {
        volume: volume === 'steady' ? 'progressive' : 'steady',
        difficulty: difficulty === 'comfortable' ? 'challenging' : 'comfortable',
      } as const;
      return changeStyle(p, { from, style }, from);
    },
  ],
  [
    'changeUnit',
    (p, from) => changeUnit(p, { from, unit: unitOn(p, from) === 'km' ? 'mi' : 'km' }, from),
  ],
  ['recalibrate', (p, from) => recalibrate(p, { distanceM: 5000, timeS: 1500, date: from })],
];

// Changes of the days from `day` on, or of the run itself
const window = 3;
type Adjusting = (p: Plan, day: IsoDate, run: RunSession) => Proposal;
const adjusting: [string, Adjusting][] = [
  [
    'goAway without running',
    (p, day) => goAway(p, { start: day, end: addDays(day, window - 1), running: 'none' }, day),
  ],
  [
    'goAway with easy runs',
    (p, day) => goAway(p, { start: day, end: addDays(day, window - 1), running: 'easy' }, day),
  ],
  ['easeOff', (p, day) => easeOff(p, { start: day, days: window }, day)],
  [
    'shortenSession',
    (p, _day, run) => {
      const limits = shortenLimits(p, run.id, run.date);
      const seconds = limits ? Math.round((limits.minS + limits.currentS) / 2) : 1;
      return shortenSession(p, run.id, { seconds }, run.date);
    },
  ],
];

function done(p: Plan, run: RunSession): Plan {
  const effort = countsForPaceCheck(run) ? { effort: 5 } : {};
  return logSession(p, { sessionId: run.id, date: run.date, status: 'done', ...effort }, run.date);
}

function expectSound(plan: Plan): void {
  expect(() => checkPlan(plan)).not.toThrow();
  const ids = idsOf(plan);
  expect(new Set(ids).size).toBe(ids.length);
}

const workoutOf = (s: RunSession) => ({ ...s, id: '', date: '', movedFrom: '', why: [] });

// The change undone, also with the move, before and after the moved run is done
function expectUndoes({ plan, moved, run }: Move, changed: Plan): void {
  expect(undoPlan(moved, changed).weeks).toEqual(moved.weeks);
  const now = changed.weeks.flatMap(runsOf).find((s) => s.id === run.id);
  if (!now) return;
  const ran = done(changed, now);
  // A run the change altered stays as it was run, with what else fits around it
  const altered = !deepEqual(workoutOf(now), workoutOf(run));
  for (const [before, since] of [[moved] as const, [plan, [moved]] as const]) {
    const undone = undoPlan(before, ran, [], since);
    expectSound(undone);
    expect(undone.log).toHaveLength(1);
    if (!altered) expect(undone.weeks).toEqual(before.weeks);
    expect(undoPlan(before, changed, [now.id], since).weeks).toEqual(undone.weeks);
  }
}

// The change undone once the run has moved after it and is done: a run the change altered stays on
// the day it was run, any other goes back to its planned day with the move
function expectUndoesBeforeMove({ plan, planned: before, run }: Move, changed: Plan): void {
  const planned = changed.weeks.flatMap(runsOf).find((s) => s.id === plannedId(run));
  if (!planned || !moveDays(changed, planned.id).includes(run.date)) return;
  const moved = moveSession(changed, planned.id, run.date).proposed;
  const there = moved.weeks.flatMap(runsOf).find((s) => s.id === run.id) as RunSession;
  const undone = undoPlan(plan, done(moved, there));
  expectSound(undone);
  const altered = !deepEqual(workoutOf(there), workoutOf(before));
  expect(undone.log?.map((l) => l.date)).toEqual([altered ? run.date : before.date]);
}

describe.each(sampledMoves)('after a move across weeks in %s', (_, moves) => {
  it('undo gives back the plan', () => {
    expect(moves.length).toBeGreaterThan(0);
    for (const { name, plan, moved, run } of moves) {
      expect(undoPlan(plan, moved), name).toEqual(plan);
      expect(undoPlan(plan, done(moved, run)).weeks, name).toEqual(plan.weeks);
    }
  });

  it.each(lasting)('%s works as without the move', (__, change) => {
    for (const move of moves) {
      for (const { startDate } of move.weeks) {
        const from = mondayOf(startDate);
        const usual = attempt(() => change(move.plan, from));
        if (!usual) continue;
        const changed = attempt(() => change(move.moved, from));
        if (!changed) throw new Error(`${move.name}: refused only after the move`);
        expectSound(changed);
        expect(runCount(changed), move.name).toBe(runCount(usual));
        // The swap of two long runs can make room for strength that the usual days have none for
        expect(strengthCount(changed), move.name).toBeGreaterThanOrEqual(strengthCount(usual));
        expectUndoes(move, changed);
        expectUndoesBeforeMove(move, usual);
      }
    }
  });

  it.each(adjusting)('%s works as without the move', (name, change) => {
    let tried = 0;
    for (const move of moves) {
      const { plan, moved, planned, run } = move;
      const changed = attempt(() => change(moved, run.date, run));
      if (!changed) {
        const usual = attempt(() => change(plan, run.date, planned));
        if (usual) throw new Error(`${move.name}: refused only after the move`);
        continue;
      }
      tried++;
      expectSound(changed);
      const left = new Set(idsOf(changed));
      const lost = sessionsOf(moved).filter((s) => !left.has(plannedId(s)));
      const away = name.startsWith('goAway') ? addDays(run.date, window - 1) : '';
      expect(
        lost.filter((s) => s.date < run.date || s.date > away),
        move.name,
      ).toEqual([]);
      expectUndoes(move, changed);
    }
    expect(tried).toBeGreaterThan(0);
  });
});

it.each<[string, (w: Week) => boolean]>([
  ['loaded', isLoaded],
  ['cutback', (w) => w.isCutback],
  ['peak', (w) => w.phase === 'peak'],
  ['taper', (w) => w.phase === 'taper'],
])('the moves above reach a %s week that every change works in', (_, isKind) => {
  const move = sampledMoves
    .flatMap(([, moves]) => moves)
    .find(({ moved, run }) => isKind(homeWeek(moved, run)) && moved.profile.paces);
  if (!move) throw new Error('no such move');
  const { moved, run } = move;
  const home = mondayOf(homeWeek(moved, run).startDate);
  for (const [, change] of lasting) expect(attempt(() => change(moved, home))).toBeDefined();
  for (const [, change] of adjusting)
    expect(attempt(() => change(moved, run.date, run))).toBeDefined();
});
