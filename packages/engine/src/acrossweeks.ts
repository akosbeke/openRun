import { isAdjusted, rebuiltWeek, unchanged } from './adjust.js';
import { PLAN_WIDE } from './checks.js';
import { addDays, daysBetween, mondayOf } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { withSessions } from './generate.js';
import { getTemplate } from './library.js';
import { logFor } from './log.js';
import { deepEqual, plannedId, relocated, sameWorkout } from './operations.js';
import type {
  Adjustment,
  IsoDate,
  Plan,
  RunSession,
  Session,
  StrengthSession,
  Week,
} from './types.js';

export type Movable = RunSession | StrengthSession;

export const isMovable = (s: Session): s is Movable => s.kind === 'run' || s.kind === 'strength';

// The day a session was planned on, wherever it is now
export const plannedDate = (s: Session): IsoDate =>
  isMovable(s) ? (s.movedFrom ?? s.date) : s.date;

export function weekOn(plan: Plan, date: IsoDate): Week | undefined {
  const week = plan.weeks.filter((w) => date >= w.startDate).at(-1);
  return week && date <= addDays(mondayOf(week.startDate), 6) ? week : undefined;
}

// The week a session was planned in, wherever it is now
export function homeWeek(plan: Plan, s: Session): Week {
  const date = plannedDate(s);
  const home = weekOn(plan, date);
  if (!home) {
    throw new PlanInvariantError(
      'dates',
      PLAN_WIDE,
      `no week holds ${date}, the planned day of ${s.id}`,
    );
  }
  return home;
}

interface Crossing {
  readonly session: Movable;
  readonly held: Week;
  readonly home: Week;
}

// The sessions held by another week than the one they were planned in
function crossings(plan: Plan): Crossing[] {
  return plan.weeks.flatMap((held) =>
    held.sessions.flatMap((session) => {
      if (!isMovable(session) || plannedDate(session) === session.date) return [];
      const home = homeWeek(plan, session);
      return home === held ? [] : [{ session, held, home }];
    }),
  );
}

// The sessions planned before `start` and moved to it or later: a plan that takes over on `start`
// replaces the weeks that hold them, and does not have them itself
export const sessionsLeftOut = (plan: Plan, start: IsoDate): Session[] =>
  plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date >= start && plannedDate(s) < start);

// The weeks as they were planned, for the limits: a session moved across weeks counts in its home
// week. The stored weeks hold it where it is run. The same objects where nothing crossed.
export function plannedWeeks(plan: Plan): readonly Week[] {
  const crossed = crossings(plan);
  if (crossed.length === 0) return plan.weeks;
  const left = new Set<Session>(crossed.map((c) => c.session));
  return plan.weeks.map((w) => {
    const arrived = crossed.filter((c) => c.home === w).map((c) => c.session);
    if (arrived.length === 0 && !w.sessions.some((s) => left.has(s))) return w;
    return withSessions(w, [...w.sessions.filter((s) => !left.has(s)), ...arrived]);
  });
}

// Whether an earlier week holds the session while new days start at the Monday of its own week. It
// is then as the days before planned it; the plan doesn't say which of the two came first
export const leftBeforeNewDays = (plan: Plan, s: Session, home: Week): boolean =>
  s.date < home.startDate &&
  (plan.adjustments ?? []).some((r) => r.kind === 'days' && r.from === home.startDate);

// The weeks, by index, whose size as planned counts a run of other days: neither to be judged nor to
// be compared with
export const weeksWithOldRuns = (plan: Plan): ReadonlySet<number> =>
  new Set(
    crossings(plan)
      .filter((c) => c.session.kind === 'run' && leftBeforeNewDays(plan, c.session, c.home))
      .map((c) => c.home.index),
  );

// The number of runs planned in the week of `monday` that earlier weeks hold
export const runsMovedOut = (plan: Plan, monday: IsoDate): number =>
  crossings(plan).filter(
    ({ session, home }) =>
      session.kind === 'run' && session.date < monday && home.startDate === monday,
  ).length;

// A strength session's slot follows the others of its week, so a new one is no adjustment
const sameTraining = (before: Session, after: Session): boolean =>
  deepEqual(
    before,
    before.kind === 'strength' && after.kind === 'strength'
      ? { ...after, slot: before.slot }
      : after,
  );

// Marks the home week of each session of `before` that crossed a week and is changed or gone in
// `after`: that week lost training too. Give a function where the mark depends on the session.
export function markHomeWeeks(
  before: Plan,
  after: Plan,
  adjustment: Adjustment | ((s: Session) => Adjustment),
): Plan {
  const crossed = crossings(before);
  if (crossed.length === 0) return after;
  const now = new Map(after.weeks.flatMap((w) => w.sessions).map((s) => [plannedId(s), s]));
  return crossed.reduce((plan, { session, home }) => {
    const next = now.get(plannedId(session));
    if (next && sameTraining(session, next)) return plan;
    const mark = typeof adjustment === 'function' ? adjustment(session) : adjustment;
    return {
      ...plan,
      weeks: plan.weeks.map((w) =>
        w.index === home.index ? rebuiltWeek(w, [...w.sessions], mark) : w,
      ),
    };
  }, after);
}

// The home weeks, by index, of the sessions up to `day` that crossed a week and that `current`
// holds adjusted, or no longer holds while `before` does
export function homesOfReduced(before: Plan, current: Plan, day: IsoDate): ReadonlySet<number> {
  const held = new Set(current.weeks.flatMap((w) => w.sessions).map(plannedId));
  const upToDay = (plan: Plan) => crossings(plan).filter(({ session }) => session.date <= day);
  return new Set(
    [
      ...upToDay(current).filter(({ session }) => isAdjusted(session)),
      ...upToDay(before).filter(({ session }) => !held.has(plannedId(session))),
    ].map(({ home }) => home.index),
  );
}

const sameRole = (a: Movable, b: Movable): boolean =>
  a.kind === 'run' && b.kind === 'run'
    ? getTemplate(a.templateId).role === getTemplate(b.templateId).role
    : a.kind === 'strength' && b.kind === 'strength' && a.type === b.type;

const isLong = (s: Movable): boolean =>
  s.kind === 'run' && getTemplate(s.templateId).role === 'long';

// The session that stands for `s` in another version of its week: of the same role, on the same
// planned day if there is one, else whatever that day holds
function counterpart(s: Movable, sessions: readonly Session[]): Movable | undefined {
  const alike = sessions.filter(isMovable).filter((x) => x.kind === s.kind);
  const role = alike.filter((x) => sameRole(x, s));
  const onDay = (x: Movable): boolean => x.date === plannedDate(s);
  // An eased session lost its role: a hard run on its planned day may be what it was
  const eased = isAdjusted(s) && !isLong(s) ? alike.find((x) => onDay(x) && !isLong(x)) : undefined;
  return role.find(onDay) ?? eased ?? role[0] ?? alike.find(onDay);
}

// The fresh session that makes room for `s`, planned before the week was made again. Without a
// counterpart it is the nearest easy one, and the long run only when nothing else is left.
function madeRoomBy(s: Movable, fresh: readonly Session[]): Movable | undefined {
  const isEasy = (x: Movable): boolean =>
    x.kind === 'run' && getTemplate(x.templateId).role === 'easy';
  const rank = (x: Movable): number => (isEasy(x) ? 0 : isLong(x) ? 2 : 1);
  const away = (x: Movable): number => Math.abs(daysBetween(plannedDate(s), x.date));
  return (
    counterpart(s, fresh) ??
    fresh
      .filter(isMovable)
      .filter((x) => x.kind === s.kind)
      .sort((a, b) => rank(a) - rank(b) || away(a) - away(b))[0]
  );
}

// The sessions of `expected`, a week as its plan makes it, that `held` lacks: what is left of
// `held` once each session has found its own
export function missingFrom(held: Week, expected: Week): Movable[] {
  let left = expected.sessions.filter(isMovable);
  for (const s of held.sessions.filter(isMovable)) {
    const own = counterpart(s, left) ?? left.find((x) => x.kind === s.kind);
    left = left.filter((x) => x !== own);
  }
  return left;
}

// The days of the week, the ones nearest to `date` first and the earlier one on a tie
const nearestDays = (week: Week, date: IsoDate): IsoDate[] =>
  Array.from({ length: 7 }, (_, i) => addDays(mondayOf(week.startDate), i)).sort(
    (a, b) => Math.abs(daysBetween(date, a)) - Math.abs(daysBetween(date, b)),
  );

// The session's own day, or the nearest one of the week without a session of its kind
function freeDay(
  s: Movable,
  week: Week,
  monday: IsoDate,
  tuneUps: ReadonlySet<IsoDate>,
): IsoDate | undefined {
  const taken = new Set(week.sessions.filter((x) => x.kind === s.kind).map((x) => x.date));
  const race = week.sessions.find((x) => x.kind === 'race');
  return nearestDays(week, s.date).find(
    (d) => d >= monday && !taken.has(d) && !tuneUps.has(d) && (!race || d < race.date),
  );
}

// The session's planned day, or the nearest one of its week that no other session of its kind has
function unclaimedDay(s: Movable, home: Week, weeks: readonly Week[]): IsoDate {
  const claimed = new Set(
    weeks
      .flatMap((w) => w.sessions)
      .filter((x) => x.kind === s.kind && x !== s)
      .map(plannedDate),
  );
  const planned = plannedDate(s);
  const [day = planned] = nearestDays(home, planned).filter((d) => !claimed.has(d));
  return day;
}

// The sessions planned before `monday` that `stored` holds after it
const movedIn = (stored: Plan, monday: IsoDate) =>
  crossings(stored).filter(
    ({ session, home }) =>
      session.date >= monday && home.startDate < monday && !logFor(stored, session.id),
  );

// Keeps the sessions that crossed `monday` right when the weeks from it on are made again. `weeks`
// are the kept weeks followed by the fresh ones. One moved out of a fresh week takes the place of a
// session there; one moved into a fresh week stays in it. `removed` are sessions of the week of
// `monday` that were removed after they had moved out of it.
export function carryAcross(
  stored: Plan,
  weeks: readonly Week[],
  monday: IsoDate,
  removed: readonly Movable[] = [],
): Week[] {
  const result = new Map(weeks.map((w) => [w.index, w]));
  const weekAt = (index: number): Week => result.get(index) as Week;
  const leaveOut = (home: Week, pick: Movable, mark: Adjustment | undefined): void => {
    const week = weekAt(home.index);
    const rest = week.sessions.filter((s) => s !== pick);
    result.set(home.index, rebuiltWeek(week, rest, mark));
  };
  const movedOut = crossings(stored).filter(
    ({ session, home }) => session.date < monday && home.startDate >= monday,
  );
  for (const { session, held, home } of movedOut) {
    const pick = madeRoomBy(session, weekAt(home.index).sessions);
    // Less than planned was left of an adjusted session, so its week stays marked
    if (pick) leaveOut(home, pick, isAdjusted(session) ? home.adjustment : undefined);
    const day = pick?.date ?? unclaimedDay(session, home, [...result.values()]);
    if (day === plannedDate(session)) continue;
    const week = weekAt(held.index);
    const onPickedDay = { ...session, movedFrom: day };
    const sessions = week.sessions.map((s) => (s === session ? onPickedDay : s));
    result.set(week.index, withSessions(week, sessions));
  }
  for (const session of removed) {
    const home = weekOn(stored, monday) as Week;
    const pick = counterpart(session, weekAt(home.index).sessions);
    if (pick) leaveOut(home, pick, home.adjustment);
  }
  const tuneUps = new Set(
    stored.weeks.flatMap((w) => w.sessions.filter((s) => s.kind === 'tuneUp').map((s) => s.date)),
  );
  for (const { session, held, home } of movedIn(stored, monday)) {
    const week = weekAt(held.index);
    const day = freeDay(session, week, monday, tuneUps);
    if (day === undefined) {
      // The session is dropped, so its own week holds less than planned
      const kept = weekAt(home.index);
      result.set(home.index, rebuiltWeek(kept, [...kept.sessions], 'shortened'));
    } else {
      const sessions = [...week.sessions, relocated(session, day)];
      result.set(week.index, rebuiltWeek(week, sessions, undefined));
    }
  }
  return [...result.values()];
}

// carryAcross can give a session that crossed a week the planned day of the one it leaves out. Gives
// the sessions of `current` back the planned days from before that. `earlier`: the plans from before
// each change since then, newest first
export function withPlannedDaysOf(earlier: readonly Plan[], current: Plan): Plan {
  // The planned days to give back, by the planned id each session has in `current`
  const days = new Map<string, IsoDate>();
  let traced = crossings(current).map(({ session }) => ({ now: plannedId(session), session }));
  let after = current;
  for (const before of earlier) {
    if (traced.length === 0) return current;
    const changed = plannedDaysChanged(before, after);
    traced = traced.map(({ now, session }) => {
      const old = changed.get(plannedId(session));
      if (!old) return { now, session };
      days.set(now, plannedDate(old));
      return { now, session: old };
    });
    after = before;
  }
  if (days.size === 0) return current;
  const asPlanned = (s: Session): Session => {
    const day = isMovable(s) ? days.get(plannedId(s)) : undefined;
    return day === undefined ? s : { ...(s as Movable), movedFrom: day };
  };
  return {
    ...current,
    weeks: current.weeks.map((w) => ({ ...w, sessions: w.sessions.map(asPlanned) })),
  };
}

// The planned ids one change gave to sessions that crossed a week, by the ones they had. What is kept by
// a planned id, such as a start time, follows its session with these
export function renamedSessions(before: Plan, after: Plan): ReadonlyMap<string, string> {
  // A move keeps every planned id: a session on the day of another one was swapped with it
  const onlyMoved =
    before.weeks.length === after.weeks.length &&
    deepEqual(before.request, after.request) &&
    deepEqual(before.adjustments, after.adjustments);
  if (before === after || onlyMoved) return new Map();
  return new Map([...plannedDaysChanged(before, after)].map(([now, was]) => [plannedId(was), now]));
}

// The sessions of `before` whose planned day a change moved within their home week, or on by a week
// where it repeated one, by the planned id they have `after` it
function plannedDaysChanged(before: Plan, after: Plan): ReadonlyMap<string, Movable> {
  const old = new Map(crossings(before).map((c) => [c.session.id, c]));
  // Without a repeat, a planned day a week later is another run's, swapped onto the day
  const repeated = after.weeks.length > before.weeks.length;
  return new Map(
    crossings(after).flatMap(({ session, home }): [string, Movable][] => {
      const was = old.get(session.id);
      return was &&
        (was.home.startDate === home.startDate ||
          (repeated && plannedDate(session) === addDays(plannedDate(was.session), 7))) &&
        plannedDate(was.session) !== plannedDate(session) &&
        sameWorkout(was.session, session)
        ? [[plannedId(session), was.session]]
        : [];
    }),
  );
}

// A session moved into a rebuilt week came with its adjustments: replaying the records on it would
// ease it a second time. Gives it back as `stored` has it, on the day it is now.
export function withoutDoubleAdjustments(stored: Plan, replayed: Plan, monday: IsoDate): Plan {
  const own = new Map(
    movedIn(stored, monday)
      .filter(({ session }) => isAdjusted(session))
      .map(({ session }) => [plannedId(session), session]),
  );
  if (own.size === 0) return replayed;
  const original = (s: Session): Session => {
    const before = s.date >= monday ? own.get(plannedId(s)) : undefined;
    return before ? relocated(before, s.date) : s;
  };
  return {
    ...replayed,
    weeks: replayed.weeks.map((w) => {
      const sessions = w.sessions.map(original);
      return unchanged(w, sessions) ? w : rebuiltWeek(w, sessions, undefined);
    }),
  };
}
