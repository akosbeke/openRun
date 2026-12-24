import { markHomeWeeks } from './acrossweeks.js';
import { easedStrength, isHard, isLongRun, rebuiltWeek, toEasy, unchanged } from './adjust.js';
import { addDays, daysBetween, mondayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { predictedRaceS } from './generate.js';
import { doneDays } from './log.js';
import { checkedInput, checkedProposal, isoDate, lastDay } from './operations.js';
import { sessionId } from './steps.js';
import {
  TUNE_UP_DAY_AFTER,
  TUNE_UP_HARD_FACTOR,
  TUNE_UP_LONG_FACTOR,
  TUNE_UP_MIN_DAYS_BEFORE_RACE,
  TUNE_UP_MIN_DISTANCE_M,
  TUNE_UP_MIN_GAP_DAYS,
  TUNE_UP_NAME_MAX_CHARS,
  TUNE_UP_RECOVERY_DAYS,
  TUNE_UP_SHAKEOUT_S,
} from './tables.js';
import { checkedGoalTimeS } from './validate.js';
import type {
  IsoDate,
  Plan,
  Proposal,
  Reason,
  RunSession,
  Session,
  StrengthSession,
  TuneUpSession,
  Week,
} from './types.js';

export type TuneUp = {
  readonly date: IsoDate;
  readonly distanceM: number;
  readonly name?: string; // only what the runner typed
  readonly goalTimeS?: number;
};

const weekEnd = (w: Week): IsoDate => addDays(mondayOf(w.startDate), 6);
const isLowerStrength = (s: StrengthSession): boolean => s.type === 'lower' || s.type === 'full';

function checkedName(v: unknown): string {
  if (typeof v !== 'string') throw new InvalidRequestError('race.name', 'must be a string');
  const name = v.trim();
  if (name.length < 1 || name.length > TUNE_UP_NAME_MAX_CHARS) {
    throw new InvalidRequestError(
      'race.name',
      `must be 1 to ${TUNE_UP_NAME_MAX_CHARS} characters`,
      { code: 'tune-up-name', params: { minChars: 1, maxChars: TUNE_UP_NAME_MAX_CHARS } },
    );
  }
  return name;
}

function checkedRace(plan: Plan, race: TuneUp, today: IsoDate): TuneUp {
  if (plan.request.kind !== 'race') {
    throw new InvalidRequestError('plan', 'only a plan with a goal race can hold a tune-up', {
      code: 'no-goal-race',
      params: { for: 'tuneUp' },
    });
  }
  if (typeof race !== 'object' || race === null) {
    throw new InvalidRequestError('race', 'must be an object');
  }
  const date = isoDate(race.date, 'race.date', 'race');
  isoDate(today, 'today');
  const sessions = plan.weeks.flatMap((w) => w.sessions);
  const mainRace = sessions.find((s) => s.kind === 'race');
  if (!mainRace) throw new InvalidRequestError('plan', 'has no race day');
  if (date < today)
    throw new InvalidRequestError('race.date', 'must be today or later', {
      code: 'date-past',
      params: { date: 'race' },
    });
  if (date < (plan.weeks[0]?.startDate ?? date) || date > lastDay(plan)) {
    throw new InvalidRequestError('race.date', 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date: 'race' },
    });
  }
  if (daysBetween(date, mainRace.date) < TUNE_UP_MIN_DAYS_BEFORE_RACE) {
    throw new InvalidRequestError(
      'race.date',
      `must be at least ${TUNE_UP_MIN_DAYS_BEFORE_RACE} days before the race`,
      { code: 'tune-up-near-race', params: { days: TUNE_UP_MIN_DAYS_BEFORE_RACE } },
    );
  }
  if (sessions.some((s) => s.kind === 'activity' && s.date === date)) {
    throw new InvalidRequestError('race.date', 'must not be a day with a planned activity', {
      code: 'tune-up-on-activity',
    });
  }
  const week = plan.weeks.find((w) => date >= w.startDate && date <= weekEnd(w));
  if (week?.phase === 'taper')
    throw new InvalidRequestError('race.date', 'must not be in the taper', {
      code: 'tune-up-in-taper',
    });
  if (
    sessions.some(
      (s) => s.kind === 'tuneUp' && Math.abs(daysBetween(s.date, date)) < TUNE_UP_MIN_GAP_DAYS,
    )
  ) {
    throw new InvalidRequestError(
      'race.date',
      `must be at least ${TUNE_UP_MIN_GAP_DAYS} days from another tune-up`,
      { code: 'tune-up-near-another', params: { days: TUNE_UP_MIN_GAP_DAYS } },
    );
  }
  const { distanceM } = race;
  if (typeof distanceM !== 'number' || !Number.isFinite(distanceM)) {
    throw new InvalidRequestError('race.distanceM', 'must be a finite number');
  }
  if (distanceM < TUNE_UP_MIN_DISTANCE_M) {
    throw new InvalidRequestError(
      'race.distanceM',
      `must be at least ${TUNE_UP_MIN_DISTANCE_M} m`,
      { code: 'tune-up-too-short', params: { minM: TUNE_UP_MIN_DISTANCE_M } },
    );
  }
  if (distanceM >= mainRace.distanceM) {
    throw new InvalidRequestError('race.distanceM', 'must be shorter than the race', {
      code: 'tune-up-not-shorter',
      params: { minM: TUNE_UP_MIN_DISTANCE_M, raceM: mainRace.distanceM },
    });
  }
  const name = race.name === undefined ? undefined : checkedName(race.name);
  const { goalTimeS } = race;
  if (goalTimeS !== undefined) checkedGoalTimeS(goalTimeS, distanceM, 'race.goalTimeS');
  return {
    date,
    distanceM,
    ...(name !== undefined && { name }),
    ...(goalTimeS !== undefined && { goalTimeS }),
  };
}

export function addTuneUp(
  plan: Plan,
  race: TuneUp,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  const checked = checkedRace(plan, race, today);
  // A race can take the place of a run skipped for it, so a skip from today on does not count
  const done = new Set(doneDays(plan, waiting));
  for (const l of plan.log ?? []) {
    if (l.status === 'skipped' && l.date >= today) done.delete(l.date);
  }
  if (done.has(checked.date)) {
    throw new InvalidRequestError('race.date', 'must not be the day of a logged run', {
      code: 'tune-up-on-log',
    });
  }
  // A logged day is history and stays as it is, so a hard logged day before the tune-up stays hard
  const dayBefore = addDays(checked.date, -1);
  const hardBefore = plan.weeks.some((w) =>
    w.sessions.some(
      (s) =>
        s.date === dayBefore &&
        ((s.kind === 'run' && (isHard(s) || isLongRun(s))) ||
          (s.kind === 'strength' && isLowerStrength(s))),
    ),
  );
  if (done.has(dayBefore) && hardBefore) {
    throw new InvalidRequestError('race.date', 'must not follow a logged hard day', {
      code: 'tune-up-after-hard-day',
    });
  }
  const placed = placeTuneUp(plan, checked, (date) => !done.has(date));
  return checkedProposal(plan, placed);
}

// The run the day before or after a race, on `day` -1 or 1
function besideRace(plan: Plan, s: RunSession, day: number, reason: Reason): RunSession {
  const length = s.estimatedDurationS;
  const targetS =
    day < 0
      ? Math.min(length, TUNE_UP_SHAKEOUT_S)
      : Math.min(Math.round(TUNE_UP_DAY_AFTER.factor * length), TUNE_UP_DAY_AFTER.capS);
  return toEasy(plan, s, targetS, reason, { plain: true });
}

// Places a validated tune-up and eases the days around it; `within` limits the days that change
export function placeTuneUp(
  plan: Plan,
  race: TuneUp,
  within: (date: IsoDate) => boolean = () => true,
): Plan {
  const dayOf = (date: IsoDate): number => daysBetween(race.date, date);
  const reasonFor = (w: Week, date: IsoDate): Reason => ({
    code: dayOf(date) < 0 ? 'TUNE_UP_BEFORE' : 'TUNE_UP_AFTER',
    params: { week: w.index },
  });
  const recoveryDays =
    race.distanceM <= 10_000 ? TUNE_UP_RECOVERY_DAYS.upTo10k : TUNE_UP_RECOVERY_DAYS.longer;
  // Taper and race weeks are already reduced: recovery and the long-run rule leave them alone
  const protectedWeek = (w: Week): boolean =>
    w.phase === 'taper' || w.sessions.some((s) => s.kind === 'race');
  const raceWeek = plan.weeks.find((w) => race.date >= w.startDate && race.date <= weekEnd(w));
  if (!raceWeek)
    throw new InvalidRequestError('race.date', 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date: 'race' },
    });
  const longRun = plan.weeks
    .flatMap((w) => w.sessions)
    .find(
      (s): s is RunSession =>
        s.kind === 'run' && isLongRun(s) && dayOf(s.date) >= 2 && dayOf(s.date) <= 7,
    );

  const placedRun = (w: Week, s: RunSession): RunSession => {
    const day = dayOf(s.date);
    const reason = reasonFor(w, s.date);
    const length = s.estimatedDurationS;
    if (Math.abs(day) === 1) return besideRace(plan, s, day, reason);
    const eased = (factor: number): RunSession =>
      toEasy(plan, s, Math.round(factor * length), reason);
    if (day === -2) return isLongRun(s) ? eased(TUNE_UP_LONG_FACTOR) : isHard(s) ? eased(1) : s;
    if (!protectedWeek(w) && day >= 2 && day <= recoveryDays && isHard(s)) {
      return eased(TUNE_UP_HARD_FACTOR);
    }
    if (!protectedWeek(w) && s === longRun) return eased(TUNE_UP_LONG_FACTOR);
    if (w === raceWeek && s.templateId === 'time-trial-5k') return eased(TUNE_UP_HARD_FACTOR);
    return s;
  };

  const placedStrength = (w: Week, s: StrengthSession): StrengthSession[] => {
    const day = dayOf(s.date);
    if (day === 0 || day === -1) return [];
    if (!isLowerStrength(s)) return [s];
    if (day === -2 || day === 1) return [];
    const recovering = !protectedWeek(w) && day >= 2 && day <= recoveryDays;
    return [recovering ? easedStrength(s, reasonFor(w, s.date)) : s];
  };

  const placed = (w: Week): Session[] =>
    w.sessions.flatMap((s): Session[] => {
      if (!within(s.date)) return [s];
      if (s.kind === 'run') return dayOf(s.date) === 0 ? [] : [placedRun(w, s)];
      if (s.kind === 'strength') return placedStrength(w, s);
      return [s];
    });

  // The race week keeps one other hard session; the ones closest to the race go easy first
  const capped = (w: Week, sessions: Session[]): Session[] => {
    const hard = sessions
      .filter((s): s is RunSession => s.kind === 'run' && isHard(s) && within(s.date))
      .sort((a, b) => Math.abs(dayOf(a.date)) - Math.abs(dayOf(b.date)));
    const others = sessions.filter((s) => s.kind === 'run' && isHard(s)).length;
    const easy = new Set(hard.slice(0, Math.max(0, others - 1)));
    return sessions.map((s) =>
      s.kind === 'run' && easy.has(s)
        ? toEasy(plan, s, s.estimatedDurationS, reasonFor(w, s.date))
        : s,
    );
  };

  const tuneUp = (w: Week): TuneUpSession => {
    const { vdot } = plan.profile;
    let targetTimeS = race.goalTimeS;
    if (targetTimeS === undefined) {
      if (vdot === undefined) {
        throw new InvalidRequestError('plan', 'has no fitness to predict a race time from', {
          code: 'tune-up-no-fitness',
        });
      }
      targetTimeS = Math.round(predictedRaceS(vdot, race.distanceM));
    }
    return {
      kind: 'tuneUp',
      id: sessionId(race.date, 'tuneUp', 1),
      date: race.date,
      ...(race.name !== undefined && { name: race.name }),
      distanceM: race.distanceM,
      targetTimeS,
      goal: race.goalTimeS !== undefined,
      effort: 5,
      why: [{ code: 'TUNE_UP', params: { week: w.index } }],
    };
  };

  const adjusted = (w: Week): Week => {
    let sessions = placed(w);
    if (w === raceWeek) {
      sessions = capped(w, sessions);
      if (within(race.date)) sessions = [...sessions, tuneUp(w)];
    }
    return unchanged(w, sessions) ? w : rebuiltWeek(w, sessions, 'tuneUp');
  };

  return markHomeWeeks(plan, { ...plan, weeks: plan.weeks.map(adjusted) }, 'tuneUp');
}

// Eases those of the sessions `ids` that are too hard for the day before or after a tune-up race:
// they were on another day when it was added. None is removed
export function easeBesideTuneUps(plan: Plan, ids: readonly string[]): Plan {
  const tuneUps = plan.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'tuneUp');
  const eased = (w: Week, s: Session): Session => {
    const race = tuneUps.find((r) => Math.abs(daysBetween(r.date, s.date)) === 1);
    if (!race || !ids.includes(s.id)) return s;
    const day = daysBetween(race.date, s.date);
    const reason: Reason = {
      code: day < 0 ? 'TUNE_UP_BEFORE' : 'TUNE_UP_AFTER',
      params: { week: w.index },
    };
    if (s.kind === 'run' && (isHard(s) || isLongRun(s))) {
      // The race may have eased it on the other day, for the other side of the race
      const why = s.why.filter((r) => r.code !== 'TUNE_UP_BEFORE' && r.code !== 'TUNE_UP_AFTER');
      return besideRace(plan, { ...s, why }, day, reason);
    }
    if (s.kind === 'strength' && day < 0 && isLowerStrength(s) && s.intensity !== 'light') {
      return easedStrength(s, reason);
    }
    return s;
  };
  const weeks = plan.weeks.map((w) => {
    const sessions = w.sessions.map((s) => eased(w, s));
    return unchanged(w, sessions) ? w : rebuiltWeek(w, sessions, 'tuneUp');
  });
  return { ...plan, weeks };
}
