import { homeWeek, isMovable } from './acrossweeks.js';
import type { Movable } from './acrossweeks.js';
import { easeOff, goAway, isLongRun } from './adjust.js';
import { checkPlan, isLoaded } from './checks.js';
import { addDays, mondayOf, WEEKDAYS } from './dates.js';
import { changeDays } from './days.js';
import { InvalidRequestError } from './errors.js';
import { RUNNERS } from './fixtures/runners.js';
import { runsOf } from './fixtures/weeks.js';
import { generatePlan } from './generate.js';
import { countsForPaceCheck, logSession } from './log.js';
import { moveDays, moveSession, plannedId, recalibrate, sameWorkout } from './operations.js';
import { runDaysOn, styleOn, unitOn } from './records.js';
import { changeStyle } from './restyle.js';
import { changeUnit } from './reunit.js';
import { shortenLimits, shortenSession } from './shorten.js';
import type { IsoDate, Plan, Proposal, RunDays, RunSession, Session, Week } from './types.js';
import { undoPlan } from './undo.js';

// So the file stays fast while every operation sees every plan
const SAMPLE = 3;

interface Move {
  readonly name: string;
  readonly plan: Plan;
  readonly moved: Plan;
  // The session before the move, and on its new day
  readonly planned: Movable;
  readonly session: Movable;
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

const isStrength = (s: Session): boolean => s.kind === 'strength';

function movesOf(name: string, plan: Plan): Move[] {
  return plan.weeks.slice(1).flatMap((later, i): Move[] => {
    const earlier = plan.weeks[i] as Week;
    const sunday = addDays(later.startDate, -1);
    const to = (planned: Session | undefined, date: IsoDate): Move[] => {
      if (!planned || !isMovable(planned) || !moveDays(plan, planned.id).includes(date)) return [];
      const moved = moveSession(plan, planned.id, date).proposed;
      const session = sessionsOf(moved).find((s) => plannedId(s) === planned.id);
      if (!session || !isMovable(session)) throw new Error(`${planned.id} is lost by its move`);
      return [
        {
          name: `${name}: ${planned.id} to ${date}`,
          plan,
          moved,
          planned,
          session,
          weeks: [earlier, later],
        },
      ];
    };
    return [
      ...to(runsOf(later).find(isLongRun), sunday),
      ...to(runsOf(earlier).at(-1), later.startDate),
      ...to(later.sessions.find(isStrength), sunday),
      ...to(earlier.sessions.filter(isStrength).at(-1), addDays(later.startDate, 1)),
    ];
  });
}

const weekKinds: [string, (w: Week) => boolean][] = [
  ['loaded', isLoaded],
  ['cutback', (w) => w.isCutback],
  ['peak', (w) => w.phase === 'peak'],
  ['taper', (w) => w.phase === 'taper'],
];

const isLongRunMove = ({ planned }: Move): boolean => planned.kind === 'run' && isLongRun(planned);

// Every SAMPLE-th move, and a long run of each kind of week the plan has
const sampledMoves = Object.entries(RUNNERS).map(([name, request]): [string, Move[]] => {
  const moves = movesOf(name, generatePlan(request));
  const ofEachKind = weekKinds.flatMap(
    ([, isKind]) =>
      moves.find((m) => isLongRunMove(m) && isKind(homeWeek(m.moved, m.session))) ?? [],
  );
  return [name, moves.filter((m, i) => i % SAMPLE === 0 || ofEachKind.includes(m))];
});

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
type Adjusting = (p: Plan, day: IsoDate, session: Movable) => Proposal;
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
    (p, _day, { id, date }) => {
      const limits = shortenLimits(p, id, date);
      const seconds = limits ? Math.round((limits.minS + limits.currentS) / 2) : 1;
      return shortenSession(p, id, { seconds }, date);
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

const runOf = (p: Plan, id: string): RunSession | undefined =>
  p.weeks.flatMap(runsOf).find((s) => s.id === id);

// The change undone, also with the move, before and after the moved run is done
function expectUndoes({ plan, moved, session }: Move, changed: Plan): void {
  expect(undoPlan(moved, changed).weeks).toEqual(moved.weeks);
  expect(undoPlan(plan, changed, [], [moved]).weeks).toEqual(plan.weeks);
  const now = runOf(changed, session.id);
  if (session.kind !== 'run' || !now) return;
  const ran = done(changed, now);
  // A run the change altered stays as it was run, with what else fits around it
  const altered = !sameWorkout(now, session);
  for (const [before, since] of [[moved] as const, [plan, [moved]] as const]) {
    const undone = undoPlan(before, ran, [], since);
    expectSound(undone);
    expect(undone.log).toHaveLength(1);
    if (!altered) expect(undone.weeks).toEqual(before.weeks);
    expect(undoPlan(before, changed, [now.id], since).weeks).toEqual(undone.weeks);
  }
}

// The change undone once the run has moved after it and is done: a run the change altered stays on
// the day it was run, any other goes back to its planned day with the move. False when the changed
// plan has no such move.
function undoesBeforeMove({ plan, planned: before, session }: Move, changed: Plan): boolean {
  const planned = runOf(changed, before.id);
  if (!planned || !moveDays(changed, planned.id).includes(session.date)) return false;
  const moved = moveSession(changed, planned.id, session.date).proposed;
  const there = runOf(moved, session.id) as RunSession;
  const undone = undoPlan(plan, done(moved, there));
  expectSound(undone);
  const day = sameWorkout(there, before) ? before.date : session.date;
  expect(undone.log?.map((l) => l.date)).toEqual([day]);
  return true;
}

// Refused by design in every week of the plan, with or without a move: a run/walk plan has no paces to
// recalibrate, and the other changes have no effect on these plans
const refused: readonly string[] = [
  'runWalkFirstTimer: recalibrate',
  'runWalkFirstTimer: changeStyle',
  'runWalkFirstTimer: changeUnit',
  'beginner5k: changeUnit',
  'firstMarathonInjury: changeUnit',
  'half205Hilly: changeStyle',
  'recoveryAfterMarathon: changeStyle',
];

describe.each(sampledMoves)('after a move across weeks in %s', (runner, moves) => {
  it('undo gives back the plan', () => {
    expect(moves.length).toBeGreaterThan(0);
    for (const { name, plan, moved, session } of moves) {
      expect(undoPlan(plan, moved), name).toEqual(plan);
      if (session.kind !== 'run') continue;
      expect(undoPlan(plan, done(moved, session)).weeks, name).toEqual(plan.weeks);
    }
  });

  it.each(lasting)('%s works as without the move', (name, change) => {
    let tried = 0;
    let undoneBeforeMove = 0;
    for (const move of moves) {
      for (const { startDate } of move.weeks) {
        const from = mondayOf(startDate);
        const usual = attempt(() => change(move.plan, from));
        if (!usual) continue;
        tried++;
        const changed = attempt(() => change(move.moved, from));
        if (!changed) throw new Error(`${move.name}: refused only after the move`);
        expectSound(changed);
        expect(runCount(changed), move.name).toBe(runCount(usual));
        // The swap of two long runs can make room for strength that the usual days have none for
        expect(strengthCount(changed), move.name).toBeGreaterThanOrEqual(strengthCount(usual));
        expectUndoes(move, changed);
        if (move.planned.kind === 'run' && undoesBeforeMove(move, usual)) undoneBeforeMove++;
      }
    }
    if (refused.includes(`${runner}: ${name}`)) {
      expect(tried).toBe(0);
    } else {
      expect(tried).toBeGreaterThan(0);
      expect(undoneBeforeMove).toBeGreaterThan(0);
    }
  });

  it.each(adjusting)('%s works as without the move', (name, change) => {
    let tried = 0;
    for (const move of moves) {
      const { plan, moved, planned, session } = move;
      if (name === 'shortenSession' && session.kind !== 'run') continue;
      const changed = attempt(() => change(moved, session.date, session));
      if (!changed) {
        const usual = attempt(() => change(plan, session.date, planned));
        if (usual) throw new Error(`${move.name}: refused only after the move`);
        continue;
      }
      tried++;
      expectSound(changed);
      const left = new Set(idsOf(changed));
      const lost = sessionsOf(moved).filter((s) => !left.has(plannedId(s)));
      const away = name.startsWith('goAway') ? addDays(session.date, window - 1) : '';
      expect(
        lost.filter((s) => s.date < session.date || s.date > away),
        move.name,
      ).toEqual([]);
      expectUndoes(move, changed);
    }
    expect(tried).toBeGreaterThan(0);
  });
});

it.each(weekKinds)('the moves above reach a %s week that every change works in', (_, isKind) => {
  const takesEveryChange = ({ moved, session }: Move): boolean => {
    const home = mondayOf(homeWeek(moved, session).startDate);
    return (
      lasting.every(([, change]) => attempt(() => change(moved, home))) &&
      adjusting.every(([, change]) => attempt(() => change(moved, session.date, session)))
    );
  };
  const longRuns = sampledMoves
    .flatMap(([, moves]) => moves)
    .filter((m) => isLongRunMove(m) && isKind(homeWeek(m.moved, m.session)));
  expect(longRuns.some(takesEveryChange)).toBe(true);
});
