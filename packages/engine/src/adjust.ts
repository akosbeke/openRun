import { markHomeWeeks } from './acrossweeks.js';
import { addDays, daysBetween, mondayOf, windowEnd } from './dates.js';
import { EngineFaultError, InvalidRequestError } from './errors.js';
import { sortSessions, weekTotals } from './generate.js';
import { getTemplate, sessionPurpose } from './library.js';
import type { Template } from './library.js';
import { doneDays } from './log.js';
import { checkedInput, checkedProposal, isoDate, lastDay } from './operations.js';
import { weekOfReason } from './reasons.js';
import { unitOn } from './records.js';
import { buildRunSession } from './steps.js';
import { strengthSession } from './strength.js';
import {
  EASE_HARD_FACTOR,
  EASE_LONG_FACTOR,
  EASE_MAX_DAYS,
  EASE_MIN_DAYS,
  MIN_EASY_RUN_S,
  RETURN_RAMP,
  STRENGTH_DOWNGRADED_MINUTES,
  TRIP_EASY_CAP_S,
  TRIP_LONG_FACTOR,
  TRIP_MAX_DAYS,
} from './tables.js';
import type {
  Adjustment,
  EaseWindow,
  IsoDate,
  Plan,
  PlanRecord,
  Proposal,
  Reason,
  RunSession,
  Session,
  Step,
  StrengthSession,
  Trip,
  Week,
} from './types.js';
import { object } from './validate.js';

export type { EaseWindow, Trip } from './types.js';

export const isHard = (s: RunSession): boolean => s.quality;
export const isLongRun = (s: RunSession): boolean => getTemplate(s.templateId).role === 'long';
export const isRunWalk = (s: RunSession): boolean => s.templateId === 'run-walk';

const STRENGTH_ORDER: readonly Adjustment[] = ['shortened', 'return', 'tuneUp', 'easing', 'away'];

export function slotOf(id: string): number {
  const slot = Number(id.slice(id.lastIndexOf('-') + 1));
  if (!Number.isInteger(slot)) throw new InvalidRequestError('id', `Bad session id "${id}"`);
  return slot;
}

const ADJUSTMENT_CODES: ReadonlySet<Reason['code']> = new Set([
  'AWAY_EASY',
  'EASING',
  'RETURN',
  'TUNE_UP_BEFORE',
  'TUNE_UP_AFTER',
  'SHORTENED',
  'EASED_FOR_ACTIVITY',
]);

const sameReason = (a: Reason, b: Reason): boolean =>
  a.code === b.code && weekOfReason(a) === weekOfReason(b);

// Whether a trip, easing, return, tune-up race or shortening changed the session
export const isAdjusted = (s: Session): boolean => s.why.some((r) => ADJUSTMENT_CODES.has(r.code));

// Earlier adjustment reasons plus this one, never the same twice
export const adjustmentReasons = (why: readonly Reason[], reason: Reason): Reason[] => {
  const earlier = why.filter((r) => ADJUSTMENT_CODES.has(r.code));
  return earlier.some((r) => sameReason(r, reason)) ? earlier : [...earlier, reason];
};

// The easy template a run turns into; `plain` makes even a long run a plain easy run
export const easyTemplateFor = (
  plan: Plan,
  s: RunSession,
  opts: { readonly plain?: boolean } = {},
): Template =>
  getTemplate(
    isLongRun(s) && opts.plain !== true
      ? 'long-easy'
      : plan.request.kind === 'recovery'
        ? 'recovery-run'
        : 'easy',
  );

export function toEasy(
  plan: Plan,
  s: RunSession,
  targetS: number,
  reason: Reason,
  opts: { readonly plain?: boolean } = {},
): RunSession {
  const week = plan.weeks.find((w) => w.sessions.some((x) => x.id === s.id));
  if (!week) throw new InvalidRequestError('id', `No session ${s.id} in the plan`);
  const template = easyTemplateFor(plan, s, opts);
  const unit = unitOn(plan, week.startDate);
  const eased = buildRunSession({
    template,
    date: s.date,
    slot: slotOf(s.id),
    targetS: Math.max(targetS, MIN_EASY_RUN_S[plan.request.runner.level]),
    progress: 0,
    isCutback: week.isCutback,
    profile: plan.profile,
    why: [sessionPurpose(template, unit), ...adjustmentReasons(s.why, reason)],
    unit,
  });
  return s.movedFrom === undefined ? eased : { ...eased, movedFrom: s.movedFrom };
}

const withoutPace = ({ target, ...step }: Step): Step => ({
  ...step,
  target: { effort: target.effort, ...(target.hrZone && { hrZone: target.hrZone }) },
});

// The run's own steps become its sea-level steps: a condition never brings the paces back
export function withoutPaceTargets(s: RunSession): RunSession {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { warmup, cooldown, baseSteps, ...rest } = s;
  return {
    ...rest,
    ...(warmup && { warmup: withoutPace(warmup) }),
    ...(cooldown && { cooldown: withoutPace(cooldown) }),
    blocks: s.blocks.map((b) => ({ ...b, steps: b.steps.map(withoutPace) })),
  };
}

export function easedStrength(s: StrengthSession, reason: Reason): StrengthSession {
  const why = adjustmentReasons(s.why, reason);
  const eased =
    s.type === 'lower' || s.type === 'full'
      ? strengthSession(s.date, 'core', 'light', STRENGTH_DOWNGRADED_MINUTES, s.slot, why)
      : strengthSession(s.date, s.type, 'light', s.minutes, s.slot, why);
  return s.movedFrom === undefined ? eased : { ...eased, movedFrom: s.movedFrom };
}

// Same sessions in the same order: nothing to rebuild or mark
export const unchanged = (w: Week, sessions: readonly Session[]): boolean =>
  sessions.length === w.sessions.length && sessions.every((s, i) => s === w.sessions[i]);

// Two sessions of one type never share a slot, or their exercise lists would match
function withDistinctSlots(sessions: Session[]): Session[] {
  const taken = new Set<string>();
  return sessions.map((s) => {
    if (s.kind !== 'strength') return s;
    const key = `${s.type}-${s.slot}`;
    if (!taken.has(key)) {
      taken.add(key);
      return s;
    }
    const other = s.slot === 'A' ? 'B' : 'A';
    const otherKey = `${s.type}-${other}`;
    if (taken.has(otherKey)) return s;
    taken.add(otherKey);
    return { ...s, slot: other };
  });
}

export function rebuiltWeek(
  w: Week,
  sessions: Session[],
  adjustment: Adjustment | undefined,
): Week {
  const strongest = [w.adjustment, adjustment]
    .filter((a): a is Adjustment => a !== undefined)
    .sort((a, b) => STRENGTH_ORDER.indexOf(b) - STRENGTH_ORDER.indexOf(a))[0];
  const sorted = withDistinctSlots(sortSessions(sessions));
  return {
    index: w.index,
    startDate: w.startDate,
    phase: w.phase,
    isCutback: w.isCutback,
    ...(strongest && { adjustment: strongest }),
    ...weekTotals(sorted),
    sessions: sorted,
  };
}

function checkedTrip(plan: Plan, trip: Trip, today: IsoDate): void {
  object(trip, 'trip', ['start', 'end', 'running']);
  const start = isoDate(trip.start, 'trip.start', 'start');
  const end = isoDate(trip.end, 'trip.end');
  isoDate(today, 'today');
  if (trip.running !== 'none' && trip.running !== 'easy') {
    throw new InvalidRequestError('trip.running', "must be 'none' or 'easy'");
  }
  if (start > end)
    throw new InvalidRequestError('trip', 'must end on or after its start', {
      code: 'trip-end-before-start',
    });
  if (start < today)
    throw new InvalidRequestError('trip.start', 'must be today or later', {
      code: 'date-past',
      params: { date: 'start' },
    });
  if (daysBetween(start, end) + 1 > TRIP_MAX_DAYS) {
    throw new InvalidRequestError('trip.end', `a trip lasts at most ${TRIP_MAX_DAYS} days`, {
      code: 'trip-too-long',
      params: { days: TRIP_MAX_DAYS },
    });
  }
  if (start < (plan.weeks[0]?.startDate ?? start) || start > lastDay(plan)) {
    throw new InvalidRequestError('trip.start', 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date: 'start' },
    });
  }
  const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
  if (race && start <= race.date && race.date <= end) {
    throw new InvalidRequestError('trip', 'may not include race day', { code: 'trip-on-race' });
  }
  const tuneUp = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'tuneUp' && start <= s.date && s.date <= end);
  if (tuneUp)
    throw new InvalidRequestError('trip', 'must not include a tune-up race', {
      code: 'trip-on-tune-up',
    });
}

type ReturnRamp = (typeof RETURN_RAMP)[number];

// The return ramp after `daysOff` days off, and the days it lasts; run/walk plans have none
function returnRamp(plan: Plan, daysOff: number) {
  const band = RETURN_RAMP.find((b) => daysOff <= b.maxDaysOff);
  if (!band)
    throw new EngineFaultError('return-band', `No return ramp band for ${daysOff} days off`);
  const ramp = plan.request.kind === 'runWalk' ? undefined : band;
  return { ramp, rampDays: 7 * (ramp?.weeks?.length ?? 0) };
}

// The trip's end clamped to the plan, and the return ramp that follows it
function tripRamp(plan: Plan, trip: Trip) {
  const end = trip.end < lastDay(plan) ? trip.end : lastDay(plan);
  const tripDays = daysBetween(trip.start, end) + 1;
  const daysOff = trip.running === 'none' ? tripDays : Math.ceil(tripDays / 2);
  return { end, ...returnRamp(plan, daysOff) };
}

const holds = (w: Week, from: IsoDate, to: IsoDate): boolean =>
  from <= addDays(mondayOf(w.startDate), 6) && to >= w.startDate;

// Taper and race weeks are already reduced: the ramp leaves them alone
const rampable = (w: Week): boolean =>
  w.phase !== 'taper' && !w.sessions.some((s) => s.kind === 'race');

// The week's sessions with the return ramp after the last day off `end` applied to the days
// `within` accepts: runs shortened or eased, and strength eased on the days their run was
function ramped(
  plan: Plan,
  w: Week,
  sessions: readonly Session[],
  end: IsoDate,
  ramp: ReturnRamp | undefined,
  within: (date: IsoDate) => boolean,
): Session[] {
  const rampWeeks = ramp?.weeks;
  if (!ramp || !rampWeeks || !rampable(w)) return [...sessions];
  const dayBack = (date: IsoDate): number => daysBetween(end, date);
  const inRamp = (date: IsoDate): boolean =>
    dayBack(date) >= 1 && dayBack(date) <= 7 * rampWeeks.length;

  // The share of its length a run keeps on a ramp day, or undefined when it stays as planned
  const rampFactor = (s: RunSession): number | undefined => {
    if (!inRamp(s.date) || isRunWalk(s)) return undefined;
    const window = Math.ceil(dayBack(s.date) / 7) - 1;
    const eased =
      !isHard(s) ||
      (window === 0 &&
        (ramp.firstWeekAllEasy === true || dayBack(s.date) <= (ramp.hardEasyDays ?? 0)));
    return eased ? rampWeeks[window] : undefined;
  };

  const back: Reason = { code: 'RETURN', params: { week: w.index } };
  const runs = sessions.map((s): Session => {
    if (s.kind !== 'run' || !within(s.date)) return s;
    const factor = rampFactor(s);
    return factor === undefined
      ? s
      : toEasy(plan, s, Math.round(factor * s.estimatedDurationS), back);
  });
  const easedDays = new Set(runs.filter((s, i) => s !== sessions[i]).map((s) => s.date));
  return runs.map((s) =>
    s.kind === 'strength' && within(s.date) && easedDays.has(s.date) ? easedStrength(s, back) : s,
  );
}

// The last day a trip changes: the end of its return ramp
export function tripReach(plan: Plan, trip: Trip): IsoDate {
  const { end, rampDays } = tripRamp(plan, trip);
  return addDays(end, rampDays);
}

const appended = (plan: Plan, record: PlanRecord): readonly PlanRecord[] => [
  ...(plan.adjustments ?? []),
  record,
];

export function goAway(
  plan: Plan,
  trip: Trip,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  checkedTrip(plan, trip, today);
  const done = doneDays(plan, waiting);
  const proposed = applyTrip(plan, trip, (date) => !done.has(date));
  return checkedProposal(plan, {
    ...proposed,
    adjustments: appended(plan, { kind: 'away', trip }),
  });
}

// Changes only the days `within` accepts; also replays a recorded trip
export function applyTrip(
  plan: Plan,
  trip: Trip,
  within: (date: IsoDate) => boolean = () => true,
): Plan {
  const { start, running } = trip;
  const { end, ramp, rampDays } = tripRamp(plan, trip);
  const inTrip = (date: IsoDate): boolean => date >= start && date <= end;

  const awayRun = (s: RunSession, reason: Reason): RunSession => {
    if (isRunWalk(s)) return s;
    const targetS = isLongRun(s)
      ? Math.round(TRIP_LONG_FACTOR * s.estimatedDurationS)
      : Math.min(s.estimatedDurationS, TRIP_EASY_CAP_S);
    return toEasy(plan, s, targetS, reason);
  };

  const adjusted = (w: Week): Week => {
    const adjustment: Adjustment | undefined = holds(w, start, end)
      ? 'away'
      : rampable(w) && rampDays > 0 && holds(w, addDays(end, 1), addDays(end, rampDays))
        ? 'return'
        : undefined;
    if (!adjustment) return w;
    const awayEasy: Reason = { code: 'AWAY_EASY', params: { week: w.index } };
    const away = w.sessions.flatMap((s): Session[] => {
      if ((s.kind !== 'run' && s.kind !== 'strength') || !within(s.date) || !inTrip(s.date)) {
        return [s];
      }
      return s.kind === 'run' && running === 'easy' ? [awayRun(s, awayEasy)] : [];
    });
    const sessions = ramped(plan, w, away, end, ramp, within);
    return unchanged(w, sessions) ? w : rebuiltWeek(w, sessions, adjustment);
  };

  return markHomeWeeks(plan, { ...plan, weeks: plan.weeks.map(adjusted) }, (s) =>
    inTrip(s.date) ? 'away' : 'return',
  );
}

// Ramps back in from `from`, the first day back, after `daysOff` days off; changes only the
// days from `from` on that `within` accepts; also replays a recorded realign
export function applyRealign(
  plan: Plan,
  record: { readonly from: IsoDate; readonly daysOff: number },
  within: (date: IsoDate) => boolean = () => true,
): Plan {
  const { from } = record;
  const { ramp } = returnRamp(plan, record.daysOff);
  const end = addDays(from, -1);
  const fromOn = (date: IsoDate): boolean => date >= from && within(date);
  const adjusted = (w: Week): Week => {
    const sessions = ramped(plan, w, w.sessions, end, ramp, fromOn);
    return unchanged(w, sessions) ? w : rebuiltWeek(w, sessions, 'return');
  };
  return markHomeWeeks(plan, { ...plan, weeks: plan.weeks.map(adjusted) }, 'return');
}

// The last day a realign changes: the end of its return ramp
export function realignReach(
  plan: Plan,
  record: { readonly from: IsoDate; readonly daysOff: number },
): IsoDate {
  return addDays(record.from, returnRamp(plan, record.daysOff).rampDays - 1);
}

function checkedWindow(plan: Plan, window: EaseWindow, today: IsoDate): void {
  object(window, 'window', ['start', 'days']);
  const start = isoDate(window.start, 'window.start', 'start');
  isoDate(today, 'today');
  if (
    !Number.isInteger(window.days) ||
    window.days < EASE_MIN_DAYS ||
    window.days > EASE_MAX_DAYS
  ) {
    throw new InvalidRequestError(
      'window.days',
      `must be a whole number from ${EASE_MIN_DAYS} to ${EASE_MAX_DAYS}`,
      { code: 'ease-days', params: { min: EASE_MIN_DAYS, max: EASE_MAX_DAYS } },
    );
  }
  if (start < today)
    throw new InvalidRequestError('window.start', 'must be today or later', {
      code: 'date-past',
      params: { date: 'start' },
    });
  if (start < (plan.weeks[0]?.startDate ?? start) || start > lastDay(plan)) {
    throw new InvalidRequestError('window.start', 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date: 'start' },
    });
  }
}

export function easeOff(
  plan: Plan,
  window: EaseWindow,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  checkedWindow(plan, window, today);
  const done = doneDays(plan, waiting);
  const proposed = applyEasing(plan, window, (date) => !done.has(date));
  return checkedProposal(plan, {
    ...proposed,
    adjustments: appended(plan, { kind: 'easing', window }),
  });
}

// Changes only the days `within` accepts; also replays a recorded easing
export function applyEasing(
  plan: Plan,
  window: EaseWindow,
  within: (date: IsoDate) => boolean = () => true,
): Plan {
  const { start } = window;
  const end = windowEnd(window);
  const inWindow = (date: IsoDate): boolean => date >= start && date <= end;

  const easedRun = (s: RunSession, reason: Reason): RunSession => {
    if (isRunWalk(s)) return s;
    const factor = isLongRun(s) ? EASE_LONG_FACTOR : isHard(s) ? EASE_HARD_FACTOR : 1;
    const plain = !isHard(s) && !isLongRun(s) && ['easy', 'recovery-run'].includes(s.templateId);
    const eased = plain
      ? { ...s, why: s.why.some((r) => sameReason(r, reason)) ? s.why : [...s.why, reason] }
      : toEasy(plan, s, Math.round(factor * s.estimatedDurationS), reason);
    return withoutPaceTargets(eased);
  };

  const adjusted = (w: Week): Week => {
    const last = addDays(mondayOf(w.startDate), 6);
    if (start > last || end < w.startDate) return w;
    const reason: Reason = { code: 'EASING', params: { week: w.index } };
    const sessions = w.sessions.map((s): Session => {
      if (!inWindow(s.date) || !within(s.date)) return s;
      if (s.kind === 'run') return easedRun(s, reason);
      return s.kind === 'strength' ? easedStrength(s, reason) : s;
    });
    return unchanged(w, sessions) ? w : rebuiltWeek(w, sessions, 'easing');
  };

  return markHomeWeeks(plan, { ...plan, weeks: plan.weeks.map(adjusted) }, 'easing');
}
