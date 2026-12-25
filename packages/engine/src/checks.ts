import { plannedWeeks, weeksWithOldRuns } from './acrossweeks.js';
import { addDays, daysBetween, mondayOf, weekdayOf } from './dates.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { getTemplate } from './library.js';
import { conditionReasons } from './conditions.js';
import { checkLog, logFor } from './log.js';
import { deepEqual, plannedId } from './operations.js';
import { isEarlyWeekRace, leadInPhase, restsBeforeRace } from './phases.js';
import { checkRecords, runDaysOn, sameRunDays, unitOn } from './records.js';
import { SESSION_ORDER, easyStepS, sessionId } from './steps.js';
import { ACTIVITY_TYPES } from './activityrecord.js';
import {
  CHECK_TOLERANCE,
  GRADIENT_TEMPLATES,
  HARD_STEP_EFFORT,
  LEVEL_LIMITS,
  LOADED_PHASES,
  LOADED_WEEKS_BEFORE_CUTBACK,
  MAX_ACTIVITIES_PER_DAY,
  MAX_ACTIVITY_S,
  MIN_EASY_RUN_S,
  MIN_PLANNED_ACTIVITY_MIN,
  RECOVERY_LAST_WEEK_STRIDES,
  MAX_REPEAT,
  MAX_RESULT_TIME_S,
  RECOVERY_MAX_EFFORT,
  STRENGTH_INTENSITY_ORDER,
  STRENGTH_MINUTES,
  STRENGTH_TYPES,
  TAPER_FACTORS,
  TUNE_UP_MIN_GAP_DAYS,
  TUNE_UP_NAME_MAX_CHARS,
} from './tables.js';
import type {
  Adjustment,
  DistanceUnit,
  IsoDate,
  PhaseName,
  Plan,
  PlanRecord,
  RaceSession,
  Reason,
  RunSession,
  Session,
  StrengthSession,
  Step,
  TuneUpSession,
  Week,
} from './types.js';

export const RULES = [
  'growth',
  'cutback',
  'longRunShare',
  'longRunCap',
  'qualityAdjacent',
  'strengthSession',
  'activity',
  'strengthGap',
  'availableDays',
  'runsPerWeek',
  'taper',
  'hardStepTargets',
  'conditions',
  'dates',
  'raceDay',
  'tuneUp',
  'phaseTiling',
  'plannedDuration',
  'uniqueIds',
  'qualityFlag',
  'recoveryEffort',
  'adjustment',
  'records',
  'log',
] as const;
export type Rule = (typeof RULES)[number];

const ADJUSTMENTS: readonly Adjustment[] = ['shortened', 'away', 'easing', 'tuneUp', 'return'];
const SHARE_EXEMPT_PHASES: readonly PhaseName[] = ['runWalk', 'leadIn', 'recovery'];
export const PLAN_WIDE = -1;

type UnitAt = (week: Week) => DistanceUnit;
type Check = (plan: Plan, unitAt: UnitAt) => void;

const isRun = (s: Session): s is RunSession => s.kind === 'run';
const runsOf = (w: Week): RunSession[] => w.sessions.filter(isRun);
const roleOf = (s: RunSession) => getTemplate(s.templateId).role;
const isLong = (s: Session): boolean => isRun(s) && roleOf(s) === 'long';
const isHard = (s: Session): boolean =>
  s.kind === 'race' ||
  s.kind === 'tuneUp' ||
  (isRun(s) && (roleOf(s) === 'long' || roleOf(s) === 'quality'));
// An adjusted week is neither a load to grow from nor part of a loaded streak
export const isLoaded = (w: Week): boolean =>
  LOADED_PHASES.includes(w.phase) && !w.isCutback && w.adjustment === undefined;
const isLowerStrength = (s: Session): s is StrengthSession =>
  s.kind === 'strength' && (s.type === 'lower' || s.type === 'full');

function fail(rule: Rule, weekIndex: number, detail: string): never {
  throw new PlanInvariantError(rule, weekIndex, detail);
}

function allSessions(plan: Plan): { week: Week; session: Session }[] {
  return plan.weeks.flatMap((week) => week.sessions.map((session) => ({ week, session })));
}

function weekEnd(w: Week): IsoDate {
  // week 0 is the lead-in and runs to the Sunday after its own Monday
  return addDays(w.index === 0 ? mondayOf(w.startDate) : w.startDate, 6);
}

const checkDates: Check = (plan) => {
  const [first] = plan.weeks;
  const start = plan.request.startDate;
  // Week 1 starts on the first Monday from the start date; an optional lead-in week 0 before it
  const firstMonday = mondayOf(addDays(start, 6));
  const firstIndex = first?.index === 0 && start !== firstMonday ? 0 : 1;
  const expectedStart = firstIndex === 0 ? start : firstMonday;
  if (first && first.startDate !== expectedStart) {
    fail('dates', 0, `week ${first.index} starts ${first.startDate}, not on the plan start`);
  }
  let previous: Session | undefined;
  plan.weeks.forEach((w, i) => {
    if (w.index !== i + firstIndex) {
      fail('dates', i, `week at position ${i} has index ${w.index}`);
    }
    if (i >= 1 && weekdayOf(w.startDate) !== 'mon') {
      fail('dates', i, `week starts ${w.startDate}, which is not a Monday`);
    }
    const prev = plan.weeks[i - 1];
    if (prev && w.startDate !== addDays(mondayOf(prev.startDate), 7)) {
      fail('dates', i, `week starts ${w.startDate}, not the Monday after the previous week`);
    }
    for (const s of w.sessions) {
      if (s.date < w.startDate || s.date > weekEnd(w)) {
        fail('dates', i, `session ${s.id} on ${s.date} falls outside the week`);
      }
      if (
        previous &&
        (s.date < previous.date ||
          (s.date === previous.date && SESSION_ORDER[previous.kind] > SESSION_ORDER[s.kind]))
      ) {
        fail('dates', i, `session ${s.id} is out of order`);
      }
      previous = s;
    }
  });
};

const checkAdjustment: Check = (plan) => {
  for (const w of plan.weeks) {
    if (w.adjustment !== undefined && !ADJUSTMENTS.includes(w.adjustment)) {
      fail('adjustment', w.index, `unknown adjustment ${JSON.stringify(w.adjustment)}`);
    }
  }
};

// The shape rules live in records.ts as request errors; here they become a failed plan rule
const checkRecordsRule: Check = (plan) => {
  try {
    checkRecords(plan);
  } catch (e) {
    if (e instanceof InvalidRequestError) fail('records', PLAN_WIDE, `${e.field} ${e.message}`);
    throw e;
  }
};

const checkLogRule: Check = (plan) => {
  try {
    checkLog(plan);
  } catch (e) {
    if (e instanceof InvalidRequestError) fail('log', PLAN_WIDE, `${e.field} ${e.message}`);
    throw e;
  }
};

const checkPhaseTiling: Check = (plan) => {
  const { phases, weeks } = plan;
  phases.forEach((p, i) => {
    const prev = phases[i - 1];
    if (prev ? p.startWeek !== prev.endWeek + 1 : p.startWeek > 1) {
      fail(
        'phaseTiling',
        PLAN_WIDE,
        `phase ${p.name} starts at week ${p.startWeek}, leaving a gap`,
      );
    }
    if (p.endWeek < p.startWeek)
      fail('phaseTiling', PLAN_WIDE, `phase ${p.name} ends before it starts`);
  });
  const last = phases[phases.length - 1];
  if (!last || last.endWeek !== weeks[weeks.length - 1]?.index) {
    fail('phaseTiling', PLAN_WIDE, 'phases do not reach the last week');
  }
  for (const w of weeks) {
    const covering = phases.find((p) => p.startWeek <= w.index && w.index <= p.endWeek);
    const expected = covering?.name ?? (w.index === 0 ? leadInPhase(plan.request.kind) : undefined);
    if (w.phase !== expected) {
      fail('phaseTiling', w.index, `week is ${w.phase} but its phase is ${expected ?? 'missing'}`);
    }
  }
};

const checkPlannedDuration: Check = (plan) => {
  for (const w of plan.weeks) {
    const sum = w.sessions.reduce(
      (total, s) =>
        total +
        (isRun(s)
          ? s.estimatedDurationS
          : s.kind === 'race' || s.kind === 'tuneUp'
            ? s.targetTimeS
            : 0),
      0,
    );
    if (Math.abs(sum - w.plannedDurationS) > CHECK_TOLERANCE.durationS) {
      fail(
        'plannedDuration',
        w.index,
        `planned ${w.plannedDurationS} s but sessions add up to ${sum} s`,
      );
    }
  }
};

const checkUniqueIds: Check = (plan) => {
  const seen = new Set<string>();
  const planned = new Set<string>();
  for (const { week, session } of allSessions(plan)) {
    if (seen.has(session.id)) fail('uniqueIds', week.index, `session id ${session.id} is repeated`);
    seen.add(session.id);
    // Imports and undo find a session by its planned id
    let id: string;
    try {
      id = plannedId(session);
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      fail('uniqueIds', week.index, `moved session ${session.id} has no planned id: ${e.message}`);
    }
    if (planned.has(id)) fail('uniqueIds', week.index, `planned id ${id} is repeated`);
    planned.add(id);
  }
};

const checkQualityFlag: Check = (plan) => {
  for (const { week, session } of allSessions(plan)) {
    if (isRun(session) && session.quality !== getTemplate(session.templateId).quality) {
      fail(
        'qualityFlag',
        week.index,
        `session ${session.id} quality flag differs from its template`,
      );
    }
  }
};

// Every run of a recovery plan stays easy, except the strides session of the last week
const checkRecoveryEffort: Check = (plan) => {
  if (plan.request.kind !== 'recovery') return;
  const weeks = plannedWeeks(plan);
  const last = weeks.at(-1);
  for (const week of weeks) {
    for (const run of runsOf(week)) {
      if (run.effort <= RECOVERY_MAX_EFFORT) continue;
      if (week === last && run.templateId === RECOVERY_LAST_WEEK_STRIDES) continue;
      fail('recoveryEffort', week.index, `run ${run.id} is effort ${run.effort}`);
    }
  }
};

// Far above any race a plan can hold: a stored plan must stay readable
const isImpossibleTime = (s: number): boolean =>
  !Number.isFinite(s) || s < 0 || s > MAX_RESULT_TIME_S;

const checkRaceDay: Check = (plan) => {
  const races = allSessions(plan).filter((x) => x.session.kind === 'race');
  const { request } = plan;
  if (request.kind !== 'race') {
    if (races.length > 0)
      fail('raceDay', races[0]?.week.index ?? PLAN_WIDE, 'plan has no race but contains one');
    return;
  }
  if (races.length !== 1)
    fail('raceDay', PLAN_WIDE, `expected one race session, found ${races.length}`);
  const [race] = races;
  if (race && race.session.date !== request.race.date) {
    fail('raceDay', race.week.index, `race is on ${race.session.date}, not ${request.race.date}`);
  }
  if (race?.session.kind === 'race' && typeof race.session.targetTimeS !== 'number') {
    fail('raceDay', race.week.index, 'race has no target time');
  }
  if (race?.session.kind === 'race') {
    const { targetTimeS, goalTimeS = targetTimeS } = race.session;
    if (isImpossibleTime(targetTimeS) || isImpossibleTime(goalTimeS)) {
      fail('raceDay', race.week.index, 'race has a time no race can have');
    }
  }
};

const checkTuneUp: Check = (plan) => {
  const tuneUps = allSessions(plan).filter(
    (x): x is { week: Week; session: TuneUpSession } => x.session.kind === 'tuneUp',
  );
  const [first] = tuneUps;
  if (!first) return;
  const mainRace = allSessions(plan).find(
    (x): x is { week: Week; session: RaceSession } => x.session.kind === 'race',
  );
  if (plan.request.kind !== 'race' || !mainRace) {
    fail('tuneUp', first.week.index, 'a plan without a race has a tune-up');
  }
  let previous: TuneUpSession | undefined;
  for (const { week, session } of tuneUps) {
    if (session.date >= mainRace.session.date) {
      fail('tuneUp', week.index, `tune-up ${session.id} is not before the race`);
    }
    if (session.name !== undefined) {
      const name = typeof session.name === 'string' ? session.name.trim() : '';
      if (name.length < 1 || name.length > TUNE_UP_NAME_MAX_CHARS) {
        fail('tuneUp', week.index, `tune-up ${session.id} has an invalid name`);
      }
    }
    if (typeof session.goal !== 'boolean') {
      fail('tuneUp', week.index, `tune-up ${session.id} has no goal flag`);
    }
    if (session.id !== sessionId(session.date, 'tuneUp', 1)) {
      fail('tuneUp', week.index, `tune-up ${session.id} does not match its date`);
    }
    if (!Number.isFinite(session.distanceM) || !Number.isFinite(session.targetTimeS)) {
      fail('tuneUp', week.index, `tune-up ${session.id} has a non-finite distance or time`);
    }
    if (!(session.targetTimeS > 0)) {
      fail('tuneUp', week.index, `tune-up ${session.id} has no positive target time`);
    }
    if (isImpossibleTime(session.targetTimeS)) {
      fail('tuneUp', week.index, `tune-up ${session.id} has a time no race can have`);
    }
    if (session.distanceM >= mainRace.session.distanceM) {
      fail('tuneUp', week.index, `tune-up ${session.id} is not shorter than the race`);
    }
    if (previous && daysBetween(previous.date, session.date) < TUNE_UP_MIN_GAP_DAYS) {
      fail('tuneUp', week.index, `tune-ups on ${previous.date} and ${session.date} are too close`);
    }
    previous = session;
  }
};

// Half a rounding step; a half mile can take longer than the 5 minutes of the base slack
function roundingPerRunS({ profile }: Plan, unit: DistanceUnit): number {
  const base = CHECK_TOLERANCE.roundingPerRunS;
  return profile.planBy === 'distance' && unit === 'mi'
    ? Math.max(base, easyStepS(profile, 'mi') / 2)
    : base;
}

// Each run's goal is rounded, so low-volume weeks get an absolute slack per run as well
const roundingSlackS = (plan: Plan, w: Week, unit: DistanceUnit): number =>
  runsOf(w).length * roundingPerRunS(plan, unit);

const checkGrowth: Check = (plan, unitAt) => {
  const { maxGrowth } = LEVEL_LIMITS[plan.request.runner.level];
  const weeks = plannedWeeks(plan);
  const exempt = weeksWithOldRuns(plan);
  let previous: Week | undefined;
  for (const w of weeks.filter((x) => isLoaded(x) && !exempt.has(x.index))) {
    const slackS = roundingSlackS(plan, w, unitAt(w));
    if (previous) {
      // Adjusted or exempt weeks between two loaded ones let growth compound over the weeks elapsed
      const from = previous.index;
      const gap = weeks.some(
        (a) =>
          (a.adjustment !== undefined || exempt.has(a.index)) &&
          a.index > from &&
          a.index < w.index,
      )
        ? w.index - from
        : 1;
      const limitS = previous.plannedDurationS * (1 + maxGrowth + CHECK_TOLERANCE.growth) ** gap;
      if (w.plannedDurationS > limitS + slackS) {
        fail(
          'growth',
          w.index,
          `${w.plannedDurationS} s after ${previous.plannedDurationS} s exceeds ${maxGrowth} growth${gap > 1 ? ` over ${gap} weeks` : ''}`,
        );
      }
    }
    previous = w;
  }
};

const checkCutback: Check = (plan) => {
  let streak = 0;
  for (const w of plan.weeks) {
    streak = isLoaded(w) ? streak + 1 : 0;
    if (streak > LOADED_WEEKS_BEFORE_CUTBACK) {
      fail('cutback', w.index, `${streak} loaded weeks in a row without a cutback`);
    }
  }
};

const checkLongRunShare: Check = (plan, unitAt) => {
  const { longRunShareCap } = LEVEL_LIMITS[plan.request.runner.level];
  const exempt = weeksWithOldRuns(plan);
  for (const w of plannedWeeks(plan).filter((x) => !exempt.has(x.index))) {
    if (SHARE_EXEMPT_PHASES.includes(w.phase) || w.adjustment !== undefined) continue;
    const total = runsOf(w).reduce((sum, s) => sum + s.estimatedDurationS, 0);
    const perRunS = roundingPerRunS(plan, unitAt(w));
    for (const s of runsOf(w).filter(isLong)) {
      // Least favourable rounding: the long run rounded up, every other run rounded down
      const longS = s.estimatedDurationS - perRunS;
      const otherS = total - s.estimatedDurationS + roundingSlackS(plan, w, unitAt(w)) - perRunS;
      if (longS / (longS + otherS) > longRunShareCap + CHECK_TOLERANCE.longRunShare) {
        fail(
          'longRunShare',
          w.index,
          `long run is ${(s.estimatedDurationS / total).toFixed(2)} of the week`,
        );
      }
    }
  }
};

const checkLongRunCap: Check = (plan) => {
  const { longRunCapMin } = LEVEL_LIMITS[plan.request.runner.level];
  for (const { week, session } of allSessions(plan)) {
    if (isRun(session) && session.estimatedDurationS > longRunCapMin * 60) {
      fail('longRunCap', week.index, `run ${session.id} is over ${longRunCapMin} minutes`);
    }
  }
};

// A rule broken by `involved` sessions; one that touches a moved session is a warning, not a failure
interface Violation {
  readonly week: Week;
  readonly detail: string;
  readonly involved: readonly Session[];
  readonly warning: Reason;
}
type Finder = (plan: Plan) => Violation[];

const isMoved = (s: Session): boolean =>
  (s.kind === 'run' || s.kind === 'strength') && s.movedFrom !== undefined;

const strictCheck =
  (rule: Rule, find: Finder): Check =>
  (plan) => {
    const violation = find(plan).find((v) => !v.involved.some(isMoved));
    if (violation) fail(rule, violation.week.index, violation.detail);
  };

const findQualityAdjacent: Finder = (plan) => {
  const violations: Violation[] = [];
  let previous: Session | undefined;
  for (const { week, session } of allSessions(plan).filter((x) => isHard(x.session))) {
    if (previous && daysBetween(previous.date, session.date) === 1) {
      violations.push({
        week,
        detail: `hard sessions on ${previous.date} and ${session.date}`,
        involved: [previous, session],
        warning: {
          code: 'MOVED_HARD_ADJACENT',
          params: { week: week.index, first: previous.date, second: session.date },
        },
      });
    }
    previous = session;
  }
  return violations;
};

const findStrengthGap: Finder = (plan) => {
  const violations: Violation[] = [];
  const sessions = allSessions(plan);
  for (const { week, session } of sessions.filter((x) => isLowerStrength(x.session))) {
    const strength = session as StrengthSession;
    const dayBefore = addDays(strength.date, -1);
    const dayNext = addDays(strength.date, 1);
    const long = sessions.find((x) => x.session.date === dayBefore && isLong(x.session));
    if (long) {
      violations.push({
        week,
        detail: `${strength.type} strength on ${strength.date} follows a long run`,
        involved: [strength, long.session],
        warning: {
          code: 'MOVED_STRENGTH_AFTER_LONG',
          params: { week: week.index, date: strength.date },
        },
      });
    }
    const hard =
      strength.intensity !== 'light' &&
      sessions.find((x) => x.session.date === dayNext && isHard(x.session));
    if (hard) {
      violations.push({
        week,
        detail: `${strength.intensity} ${strength.type} strength on ${strength.date} precedes a hard day`,
        involved: [strength, hard.session],
        warning: {
          code: 'MOVED_STRENGTH_BEFORE_HARD',
          params: { week: week.index, date: strength.date },
        },
      });
    }
  }
  return violations;
};

const findUnavailableRuns: Finder = (plan) =>
  allSessions(plan)
    .filter(
      ({ week, session }) =>
        isRun(session) &&
        !runDaysOn(plan, week.startDate).availableDays.includes(weekdayOf(session.date)),
    )
    .map(({ week, session }) => ({
      week,
      detail: `run ${session.id} is on ${weekdayOf(session.date)}`,
      involved: [session],
      warning: {
        code: 'MOVED_RUN_UNAVAILABLE',
        params: { week: week.index, date: session.date },
      },
    }));

const checkStrengthSession: Check = (plan) => {
  for (const { week, session } of allSessions(plan)) {
    if (session.kind !== 'strength') continue;
    const bad = !STRENGTH_TYPES.includes(session.type)
      ? 'type'
      : !STRENGTH_INTENSITY_ORDER.includes(session.intensity)
        ? 'intensity'
        : !STRENGTH_MINUTES.includes(session.minutes)
          ? 'minutes'
          : session.slot !== 'A' && session.slot !== 'B'
            ? 'slot'
            : undefined;
    if (bad) fail('strengthSession', week.index, `strength ${session.id} has an invalid ${bad}`);
  }
};

// Each planned activity has a record of the same date, type, minutes and effort, and the reverse
const checkActivity: Check = (plan) => {
  const records = (plan.adjustments ?? []).filter(
    (r): r is Extract<PlanRecord, { kind: 'activity' }> => r.kind === 'activity',
  );
  const perDay = new Map<IsoDate, number>();
  const unmatched = [...records];
  for (const { week, session } of allSessions(plan)) {
    if (session.kind !== 'activity') continue;
    const bad = !ACTIVITY_TYPES.includes(session.type)
      ? 'type'
      : !Number.isInteger(session.minutes) ||
          session.minutes < MIN_PLANNED_ACTIVITY_MIN ||
          session.minutes > MAX_ACTIVITY_S / 60
        ? 'minutes'
        : session.effort !== undefined && ![1, 2, 3, 4, 5].includes(session.effort)
          ? 'effort'
          : !Array.isArray(session.why)
            ? 'why'
            : undefined;
    if (bad) fail('activity', week.index, `activity ${session.id} has an invalid ${bad}`);
    const ids = Array.from({ length: MAX_ACTIVITIES_PER_DAY }, (_, n) =>
      sessionId(session.date, 'activity', n),
    );
    if (!ids.includes(session.id)) {
      fail('activity', week.index, `activity ${session.id} has an id the engine did not make`);
    }
    const count = (perDay.get(session.date) ?? 0) + 1;
    if (count > MAX_ACTIVITIES_PER_DAY) {
      fail(
        'activity',
        week.index,
        `${session.date} has more than ${MAX_ACTIVITIES_PER_DAY} activities`,
      );
    }
    perDay.set(session.date, count);
    const at = unmatched.findIndex(
      (r) =>
        r.date === session.date &&
        r.type === session.type &&
        r.minutes === session.minutes &&
        r.effort === session.effort,
    );
    if (at < 0) fail('activity', week.index, `activity ${session.id} has no record`);
    unmatched.splice(at, 1);
  }
  if (unmatched.length > 0) {
    fail('activity', PLAN_WIDE, `activity record on ${unmatched[0]?.date} has no session`);
  }
};

const checkQualityAdjacent = strictCheck('qualityAdjacent', findQualityAdjacent);
const checkStrengthGap = strictCheck('strengthGap', findStrengthGap);
const checkAvailableDays = strictCheck('availableDays', findUnavailableRuns);

const checkRunsPerWeek: Check = (plan) => {
  for (const w of plannedWeeks(plan)) {
    const { runsPerWeek } = runDaysOn(plan, w.startDate);
    if (runsOf(w).length > runsPerWeek) {
      fail('runsPerWeek', w.index, `${runsOf(w).length} runs, limit ${runsPerWeek}`);
    }
  }
};

// A race on Monday to Wednesday leaves its week only the race, so that week has no taper factor
function earlyRaceWeek(plan: Plan): Week | undefined {
  const race = allSessions(plan).find((x) => x.session.kind === 'race');
  return race && isEarlyWeekRace(race.session.date) ? race.week : undefined;
}

const checkTaper: Check = (plan, unitAt) => {
  const raceOnly = earlyRaceWeek(plan);
  if (raceOnly && runsOf(raceOnly).length > 0) {
    fail(
      'taper',
      raceOnly.index,
      'the week of a Monday-to-Wednesday race holds runs besides the race',
    );
  }
  const weeks = plannedWeeks(plan);
  const taper = weeks.filter((w) => w.phase === 'taper' && w.index !== raceOnly?.index);
  const [first] = taper;
  if (!first) return;
  const factors = TAPER_FACTORS[taper.length];
  const before = weeks.slice(0, first.index);
  const exempt = weeksWithOldRuns(plan);
  const reference = before.filter((w) => isLoaded(w) && !exempt.has(w.index)).pop();
  // Time off or an exempt week after the last loaded one leaves the taper nothing fair to compare
  // against
  const unreferenced = before.some(
    (w) =>
      (w.adjustment !== undefined || (isLoaded(w) && exempt.has(w.index))) &&
      (!reference || w.index > reference.index),
  );
  if (!factors || (!reference && !unreferenced)) {
    fail('taper', first.index, `no taper factors or loaded week for a ${taper.length}-week taper`);
  }
  if (!reference || unreferenced) return;
  const ref = reference.plannedDurationS;
  const referenceDays = runDaysOn(plan, reference.startDate);
  taper.forEach((w, i) => {
    const expected = (factors[i] ?? fail('taper', w.index, 'taper factor missing')) * ref;
    if (w.adjustment !== undefined || exempt.has(w.index)) return;
    const slack = CHECK_TOLERANCE.taper * ref + roundingSlackS(plan, w, unitAt(w));
    const race = w.sessions.find((s) => s.kind === 'race');
    if (!race) {
      // A week that loses run days to the pre-race rest days, or runs on other days than the
      // reference week, has the factor as a ceiling only
      const request = plan.request;
      const days = runDaysOn(plan, w.startDate);
      const restsTaken =
        (request.kind === 'race' &&
          restsBeforeRace(request.race.date, days.availableDays, w.startDate)) ||
        !sameRunDays(days, referenceDays);
      const off = restsTaken
        ? w.plannedDurationS - expected
        : Math.abs(w.plannedDurationS - expected);
      if (off > slack) {
        fail('taper', w.index, `${w.plannedDurationS} s, expected about ${Math.round(expected)} s`);
      }
      return;
    }
    // Race week: the factor is a ceiling, race included. When the race and one shakeout at the
    // easy floor already outweigh it, the week holds only short easy runs before the race.
    const floorS = MIN_EASY_RUN_S[plan.request.runner.level];
    if (race.targetTimeS + floorS > expected) {
      const longest = floorS + roundingPerRunS(plan, unitAt(w));
      const heavy = runsOf(w).find(
        (s) => s.templateId !== 'easy' || s.estimatedDurationS > longest,
      );
      if (heavy) fail('taper', w.index, `run ${heavy.id} is more than a short easy run`);
    } else if (w.plannedDurationS > expected + slack) {
      fail('taper', w.index, `${w.plannedDurationS} s, ceiling about ${Math.round(expected)} s`);
    }
  });
};

function stepsOf(s: RunSession): Step[] {
  return [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown].filter(
    (step): step is Step => step !== undefined,
  );
}

const checkHardStepTargets: Check = (plan) => {
  const { paces, hrZones } = plan.profile;
  for (const { week, session } of allSessions(plan)) {
    if (!isRun(session)) continue;
    const template = getTemplate(session.templateId);
    const effortOnly = template.zone === 'effort' || GRADIENT_TEMPLATES.includes(template.id);
    // Too hot or too high for pace targets: the run goes by effort and heart rate
    const unpaced = session.why.some(
      (r) => (r.code === 'HOT_DAY' || r.code === 'ALTITUDE') && !r.params.paces,
    );
    for (const { target } of stepsOf(session)) {
      if (target.pace && !(target.pace.fast < target.pace.slow)) {
        fail('hardStepTargets', week.index, `step in ${session.id} has an empty pace window`);
      }
      if (target.effort < HARD_STEP_EFFORT || unpaced) continue;
      const hasTarget = target.pace !== undefined || target.hrZone !== undefined;
      const targetRequired = (paces ?? hrZones) !== undefined && !(effortOnly && !hrZones);
      if (!hasTarget && targetRequired) {
        fail(
          'hardStepTargets',
          week.index,
          `hard step in ${session.id} has no pace or heart-rate zone`,
        );
      }
      if (paces && !effortOnly && target.pace === undefined) {
        fail('hardStepTargets', week.index, `hard step in ${session.id} has no pace window`);
      }
    }
  }
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown, min: number, max = Infinity): boolean =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

const isNumber = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);

const isStep = (v: unknown): boolean =>
  isObject(v) &&
  ['run', 'walk', 'recover'].includes(v.kind as string) &&
  isObject(v.goal) &&
  isObject(v.target) &&
  isCount(v.target.effort, 1, 5);

const hasNumericPaces = (step: unknown): boolean => {
  const { pace, paceCeiling } = (step as { target: Record<string, unknown> }).target;
  return (
    (pace === undefined || (isObject(pace) && isNumber(pace.fast) && isNumber(pace.slow))) &&
    (paceCeiling === undefined || isNumber(paceCeiling))
  );
};

// Sea-level steps restored from a file have the shape the screens and the Watch walk
const isRunSteps = (v: unknown): boolean =>
  isObject(v) &&
  (v.warmup === undefined || (isStep(v.warmup) && hasNumericPaces(v.warmup))) &&
  (v.cooldown === undefined || (isStep(v.cooldown) && hasNumericPaces(v.cooldown))) &&
  Array.isArray(v.blocks) &&
  v.blocks.length > 0 &&
  v.blocks.every(
    (b) =>
      isObject(b) &&
      isCount(b.repeat, 1, MAX_REPEAT) &&
      Array.isArray(b.steps) &&
      b.steps.length > 0 &&
      b.steps.every((st) => isStep(st) && hasNumericPaces(st)),
  );

const isBoolean = (v: unknown): boolean => typeof v === 'boolean';
const CONDITION_PARAMS = {
  HOT_DAY: { celsius: isNumber, pct: isNumber, paces: isBoolean },
  ALTITUDE: { metres: isNumber, pct: isNumber, paces: isBoolean, reps: isBoolean },
} as const;

type ConditionReason = Extract<Reason, { code: keyof typeof CONDITION_PARAMS }>;

const isConditionReason = (r: Reason): r is ConditionReason =>
  r.code === 'HOT_DAY' || r.code === 'ALTITUDE';

const hasConditionParams = (r: ConditionReason): boolean => {
  const params: unknown = r.params;
  const expected = CONDITION_PARAMS[r.code];
  return (
    isObject(params) &&
    Object.entries(expected).every(([key, valid]) => valid(params[key])) &&
    Object.keys(params).length === Object.keys(expected).length
  );
};

// A run keeps its sea-level steps exactly when heat or altitude eased it; an unlogged run is eased
// for the records of its day, a logged one keeps the paces it was run at
const checkConditions: Check = (plan) => {
  for (const { week, session } of allSessions(plan)) {
    if (!isRun(session)) continue;
    const fault = (detail: string) => fail('conditions', week.index, `${session.id} ${detail}`);
    const reasons = session.why.filter(isConditionReason);
    if (reasons.length > 0 !== (session.baseSteps !== undefined)) {
      fault(
        reasons.length > 0
          ? 'is eased for heat or altitude without its sea-level steps'
          : 'keeps sea-level steps without heat or altitude',
      );
    }
    if (session.baseSteps !== undefined && !isRunSteps(session.baseSteps)) {
      fault('has sea-level steps of the wrong shape');
    }
    if (!reasons.every(hasConditionParams))
      fault('has a heat or altitude reason of the wrong shape');
    if (!logFor(plan, session.id) && !deepEqual(reasons, conditionReasons(plan, session))) {
      fault('is eased for other heat or altitude than the records of its day');
    }
  }
};

const CHECKS: Record<Rule, Check> = {
  adjustment: checkAdjustment,
  records: checkRecordsRule,
  log: checkLogRule,
  dates: checkDates,
  phaseTiling: checkPhaseTiling,
  plannedDuration: checkPlannedDuration,
  uniqueIds: checkUniqueIds,
  qualityFlag: checkQualityFlag,
  recoveryEffort: checkRecoveryEffort,
  raceDay: checkRaceDay,
  tuneUp: checkTuneUp,
  growth: checkGrowth,
  cutback: checkCutback,
  longRunShare: checkLongRunShare,
  longRunCap: checkLongRunCap,
  qualityAdjacent: checkQualityAdjacent,
  strengthSession: checkStrengthSession,
  activity: checkActivity,
  strengthGap: checkStrengthGap,
  availableDays: checkAvailableDays,
  runsPerWeek: checkRunsPerWeek,
  taper: checkTaper,
  hardStepTargets: checkHardStepTargets,
  conditions: checkConditions,
};

// `unitAt` gives a week's unit for a plan that does not hold its unit records yet
export function checkPlan(plan: Plan, unitAt: UnitAt = (w) => unitOn(plan, w.startDate)): void {
  for (const check of Object.values(CHECKS)) check(plan, unitAt);
}

const firstDate = (v: Violation): IsoDate => v.involved.map((s) => s.date).sort()[0] as IsoDate;

// Rules broken only because a session was moved, by week then by date
export function planWarnings(plan: Plan): Reason[] {
  return [findQualityAdjacent, findStrengthGap, findUnavailableRuns]
    .flatMap((find) => find(plan))
    .filter((v) => v.involved.some(isMoved))
    .sort((a, b) => a.week.index - b.week.index || firstDate(a).localeCompare(firstDate(b)))
    .map((v) => v.warning);
}
