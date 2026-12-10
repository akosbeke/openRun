import { checkPlan } from './checks.js';
import { addDays, daysBetween, WEEKDAYS, weekdayOf } from './dates.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { candidatesFor, getTemplate, selectTemplate } from './library.js';
import type { Template } from './library.js';
import { nearestStandard, planCalendar, racePhases } from './phases.js';
import { buildProfile } from './profile.js';
import { runWalkSession, runWalkStartIndex, runWalkWeeksNeeded } from './runwalk.js';
import { layoutWeek, qualityCount } from './skeleton.js';
import type { DayRole } from './skeleton.js';
import { buildRunSession, easyStepS, sessionId } from './steps.js';
import type { SessionInput } from './steps.js';
import { placeStrength } from './strength.js';
import {
  ESTIMATED_TIME_TRIAL_WEEKS,
  GOAL_ROUNDING,
  LEVEL_LIMITS,
  LOW_FREQUENCY_MAX_QUALITY,
  LOW_FREQUENCY_RUNS,
  MAX_EASY_RUN_S,
  MIN_EASY_RUN_S,
  PRE_RACE_EASY_DAYS_OUT,
  PRE_RACE_REST_DAYS,
  QUALITY_CAPACITY_S,
  QUALITY_FIT_STEP,
  RACE_PLAN_CONTINUOUS_MIN,
  START_VOLUME_FACTOR,
  TIME_TRIAL_MIN_LOADED_WEEKS,
} from './tables.js';
import type {
  Distance,
  IsoDate,
  PhaseName,
  Plan,
  PlanRequest,
  Profile,
  RaceSession,
  Reason,
  RunSession,
  Session,
  TemplateId,
  Week,
  Weekday,
} from './types.js';
import { validateRequest } from './validate.js';
import { distanceMetres, predictRaceTimeS } from './vdot.js';
import { volumeCurve } from './volumes.js';
import type { WeekVolume } from './volumes.js';

export const ENGINE_VERSION = '0.1.0';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
type Role = DayRole | 'race';
type Roles = Record<Weekday, Role>;
type PlanPhase = Plan['phases'][number];

export interface WeekFrame {
  index: number;
  startDate: IsoDate;
  phase: PhaseName;
  volume?: WeekVolume; // absent in run/walk weeks
  roles: Roles;
  isRaceWeek: boolean;
}

const BUILD_PEAK: readonly PhaseName[] = ['build', 'peak'];
// Quality sessions placed by rule rather than picked by rotation
const UNROTATED: readonly TemplateId[] = ['time-trial-5k', 'sharpener'];
const LOADED: readonly PhaseName[] = ['base', 'build', 'peak'];
const isHard = (role: Role): boolean => role === 'long' || role === 'quality' || role === 'race';
const dateOf = (weekStart: IsoDate, day: Weekday): IsoDate =>
  addDays(weekStart, WEEKDAYS.indexOf(day));

function raceName(distance: Distance): string {
  if (typeof distance !== 'string') return `${distance.customM / 1000} km race`;
  return { '5k': '5K race', '10k': '10K race', half: 'Half marathon', marathon: 'Marathon' }[
    distance
  ];
}

// What the runs besides the long run can hold: the most quality sessions a week can carry at a
// short quality length, the rest at the longest easy run
function otherRunsCapS(req: RaceRequest): number {
  const { level, runsPerWeek } = req.runner;
  const others = runsPerWeek - 1;
  const lowFrequency = runsPerWeek <= LOW_FREQUENCY_RUNS ? LOW_FREQUENCY_MAX_QUALITY : Infinity;
  const quality = Math.min(LEVEL_LIMITS[level].maxQuality, lowFrequency, others);
  return quality * QUALITY_CAPACITY_S + (others - quality) * MAX_EASY_RUN_S[level];
}

// The stated or default start volume, raised to what the week's runs need at the easy floor
function statedStartVolume(
  req: RaceRequest,
  conversionPace: number,
): { startS: number; reasons: Reason[] } {
  const { level, runsPerWeek } = req.runner;
  const limits = LEVEL_LIMITS[level];
  const current = req.fitness.weeklyVolumeKm;
  const km =
    current === undefined
      ? limits.defaultStartKm
      : Math.min(START_VOLUME_FACTOR * current, limits.startCapKm);
  const floorS = runsPerWeek * MIN_EASY_RUN_S[level];
  if (km * conversionPace >= floorS) return { startS: km * conversionPace, reasons: [] };
  const toKm = (n: number) => Math.round(n * 10) / 10;
  return {
    startS: floorS,
    reasons: [
      {
        code: 'START_VOLUME_RAISED',
        params: { fromKm: toKm(km), toKm: toKm(floorS / conversionPace) },
      },
    ],
  };
}

// Days of the week starting weekStart fixed by the race: the race itself, rest after it and on
// the two days before it, and an easy run 3 days out. The days before can fall in the week before.
export function raceDayRoles(
  raceDate: IsoDate,
  availableDays: readonly Weekday[],
  weekStart: IsoDate,
): Partial<Roles> {
  const fixed: Partial<Roles> = {};
  for (const day of WEEKDAYS) {
    const daysOut = daysBetween(dateOf(weekStart, day), raceDate);
    if (daysOut === 0) fixed[day] = 'race';
    else if (daysOut < 0 || daysOut <= PRE_RACE_REST_DAYS) fixed[day] = 'rest';
    else if (daysOut === PRE_RACE_EASY_DAYS_OUT && availableDays.includes(day)) fixed[day] = 'easy';
  }
  return fixed;
}

// The race falls on or before the last pre-race rest day of its week, so no run fits before it
export function isEarlyWeekRace(raceDate: IsoDate): boolean {
  return WEEKDAYS.indexOf(weekdayOf(raceDate)) <= PRE_RACE_REST_DAYS;
}

function taperOneWeekEarlier(phases: readonly PlanPhase[]): PlanPhase[] {
  const moved = phases.map((p, i) => {
    if (p.name === 'taper') return { ...p, startWeek: p.startWeek - 1 };
    return phases[i + 1]?.name === 'taper' ? { ...p, endWeek: p.endWeek - 1 } : p;
  });
  return moved.filter((p) => p.endWeek >= p.startWeek);
}

export function layoutFrame(
  req: RaceRequest,
  startDate: IsoDate,
  index: number,
  phase: PhaseName,
  volume: WeekVolume | undefined,
  isRaceWeek: boolean,
  previousSunday?: Role,
): { frame: WeekFrame; reasons: Reason[] } {
  const { runner, style } = req;
  const quality = qualityCount({
    difficulty: style.difficulty,
    level: runner.level,
    runsPerWeek: runner.runsPerWeek,
    phase,
    isCutback: volume?.isCutback ?? false,
    weekNumber: index,
    maxQuality: LEVEL_LIMITS[runner.level].maxQuality,
  });
  const fixed = raceDayRoles(req.race.date, runner.availableDays, startDate);
  const open = runner.availableDays.filter((d) => fixed[d] !== 'rest' && fixed[d] !== 'race');
  const hasRace = Object.values(fixed).includes('race');
  // Before an early-week race the long-run day may be taken; the long run moves to the first open day
  const longRunDay =
    hasRace || fixed[runner.longRunDay] === undefined
      ? runner.longRunDay
      : (open.find((d) => fixed[d] === undefined) ?? runner.longRunDay);
  const planned = Math.min(runner.runsPerWeek, open.length + (hasRace ? 1 : 0));
  const runs = volume ? runsThatFit(volume, planned, fixed, MIN_EASY_RUN_S[runner.level]) : planned;
  const layout = layoutWeek({
    availableDays: runner.availableDays,
    runs,
    longRunDay,
    // Outside race week an easy run stays beside the long run, to take up the week's remaining time
    quality: hasRace ? quality : Math.min(quality, Math.max(0, runs - 2)),
    fixed,
    ...(previousSunday ? { previousSunday } : {}),
    ...(volume?.longRunS === 0 ? { longRun: false } : {}),
  });
  const reasons: Reason[] =
    runs < planned ? [{ code: 'RUNS_REDUCED', params: { from: planned, to: runs } }] : [];
  const frame: WeekFrame = {
    index,
    startDate,
    phase,
    ...(volume ? { volume } : {}),
    roles: layout.roles,
    isRaceWeek,
  };
  return { frame, reasons: [...reasons, ...layout.reasons] };
}

// Fewest runs down from `planned` whose runs besides the long run, at the easy floor, overshoot
// the week by at most half a rounding step
function runsThatFit(
  volume: WeekVolume,
  planned: number,
  fixed: Partial<Roles>,
  floorS: number,
): number {
  const hasRace = Object.values(fixed).includes('race');
  const longS = hasRace ? 0 : volume.longRunS;
  // The fixed days stay, and so does the long run
  const minRuns = Object.values(fixed).filter((r) => r !== 'rest').length + (longS > 0 ? 1 : 0);
  const others = (n: number) => n - (hasRace ? 1 : 0) - (longS > 0 ? 1 : 0);
  let runs = planned;
  const overshootS = (n: number) => others(n) * floorS - (volume.targetS - longS);
  while (runs > minRuns && others(runs) > 1 && overshootS(runs) > GOAL_ROUNDING.timeS / 2) {
    runs--;
  }
  return runs;
}

// The largest progress, in 0.1 steps down to 0, whose session fits the time budget
export function fitToBudget(input: SessionInput, budgetS: number): RunSession {
  let session = buildRunSession(input);
  for (let progress = input.progress; session.estimatedDurationS > budgetS && progress > 0;) {
    progress = Math.max(0, progress - QUALITY_FIT_STEP);
    session = buildRunSession({ ...input, progress });
  }
  return session;
}

function hasQualitySlot(frame: WeekFrame | undefined): boolean {
  return frame !== undefined && WEEKDAYS.some((d) => frame.roles[d] === 'quality');
}

export type TimeTrialPlacement =
  { readonly index: number; readonly reason: Reason } | { readonly skipped: Reason };

// Weeks that may hold the time trial, in order; the first one it fits in gets it
export function timeTrialWeek(
  frames: readonly WeekFrame[],
  profile: Profile,
  fits: (frame: WeekFrame) => boolean,
): TimeTrialPlacement | undefined {
  const candidates: { frame: WeekFrame; reason: Reason }[] = [];
  if (profile.vdotEstimated) {
    for (const n of ESTIMATED_TIME_TRIAL_WEEKS) {
      const frame = frames[n - 1];
      if (frame && hasQualitySlot(frame)) {
        candidates.push({ frame, reason: { code: 'TIME_TRIAL_ESTIMATED_FITNESS' } });
      }
    }
  }
  let loaded = 0;
  for (const [i, frame] of frames.entries()) {
    const cutback = frame.volume?.isCutback ?? false;
    if (
      cutback &&
      loaded >= TIME_TRIAL_MIN_LOADED_WEEKS &&
      frames[i + 1]?.phase === 'build' &&
      hasQualitySlot(frame)
    ) {
      candidates.push({ frame, reason: { code: 'TIME_TRIAL_RECALIBRATE' } });
    }
    if (LOADED.includes(frame.phase) && !cutback) loaded++;
  }
  if (candidates.length === 0) return undefined;
  const placed = candidates.find((c) => fits(c.frame));
  return placed
    ? { index: placed.frame.index, reason: placed.reason }
    : { skipped: { code: 'TIME_TRIAL_SKIPPED' } };
}

function progressOf(frames: readonly WeekFrame[], frame: WeekFrame): number {
  const loaded = frames.filter((f) => BUILD_PEAK.includes(f.phase));
  const position = loaded.indexOf(frame);
  return position <= 0 || loaded.length < 2 ? 0 : position / (loaded.length - 1);
}

interface History {
  quality: TemplateId[];
  long: TemplateId[];
}

// A quality session too big for the week falls back to the shortest alternative that fits;
// undefined means none fits and the slot becomes an easy run
export function fitQuality(
  build: (template: Template) => RunSession,
  template: Template,
  alternatives: readonly Template[],
  budgetS: number,
): RunSession | undefined {
  const first = build(template);
  if (first.estimatedDurationS <= budgetS) return first;
  const shortest = alternatives
    .map(build)
    .reduce((a, b) => (b.estimatedDurationS < a.estimatedDurationS ? b : a), first);
  return shortest.estimatedDurationS <= budgetS ? shortest : undefined;
}

function runWalkSessions(req: RaceRequest, profile: Profile, frame: WeekFrame): RunSession[] {
  const row = runWalkStartIndex(req.runner.canRunContinuouslyMinutes) + frame.index - 1;
  return WEEKDAYS.filter((d) => frame.roles[d] === 'long' || frame.roles[d] === 'easy').map((d) =>
    runWalkSession({
      weekIndex: row,
      date: dateOf(frame.startDate, d),
      slot: 1,
      longer: frame.roles[d] === 'long',
      profile,
    }),
  );
}

function runSessions(
  req: RaceRequest,
  profile: Profile,
  frames: readonly WeekFrame[],
  frame: WeekFrame,
  timeTrial: { index: number; reason: Reason } | undefined,
  history: History,
): { sessions: RunSession[]; easyS: number; reasons: Reason[]; roles: Roles } {
  const { volume, roles, startDate, phase } = frame;
  const runDays = WEEKDAYS.filter((d) => roles[d] !== 'rest' && roles[d] !== 'race');

  if (!volume) {
    return { sessions: runWalkSessions(req, profile, frame), easyS: 0, reasons: [], roles };
  }

  const isCutback = volume.isCutback;
  const progress = progressOf(frames, frame);
  const weekWhy: Reason[] = [
    { code: 'PHASE_PURPOSE', params: { phase } },
    ...(isCutback ? [{ code: 'CUTBACK_WEEK' } as const] : []),
    ...(phase === 'taper' ? [{ code: 'TAPER_WEEK' } as const] : []),
  ];
  const longDay = volume.longRunS > 0 ? runDays.find((d) => roles[d] === 'long') : undefined;
  const qualityDays = runDays.filter((d) => roles[d] === 'quality');
  const plainDays = runDays.filter((d) => d !== longDay && roles[d] !== 'quality');
  const otherRuns = Math.max(1, runDays.length - (longDay ? 1 : 0));
  const sideS = (volume.targetS - (longDay ? volume.longRunS : 0)) / otherRuns;

  const build = (
    template: Template,
    day: Weekday,
    targetS: number,
    extra: Reason[] = [],
    budgetS = sideS,
  ): RunSession =>
    fitToBudget(
      {
        template,
        date: dateOf(startDate, day),
        slot: 1,
        targetS,
        progress,
        isCutback,
        profile,
        why: [
          {
            code: 'SESSION_PURPOSE',
            params: { templateId: template.id, purpose: template.purpose },
          },
          ...weekWhy,
          ...extra,
        ],
      },
      template.quality ? budgetS : Infinity,
    );
  const selectInput = (role: 'quality' | 'long') => ({
    role,
    phase,
    distance: nearestStandard(req.race.distance),
    level: req.runner.level,
    elevation: req.race.elevation,
    planBy: profile.planBy,
    isCutback,
    weekNumber: frame.index,
  });
  const select = (role: 'quality' | 'long'): Template =>
    selectTemplate({ ...selectInput(role), history: history[role] });

  const sessions: RunSession[] = [];
  const reasons: Reason[] = [];
  const easyDays = [...plainDays];
  const stepS = easyStepS(profile);
  if (longDay) {
    const long = select('long');
    history.long.push(long.id);
    // Each segment rounds on its own; step down until the rounded run is within half a step of
    // its target and within the level cap
    const capS = Math.min(
      LEVEL_LIMITS[req.runner.level].longRunCapMin * 60,
      volume.longRunS + stepS / 2,
    );
    let longS = volume.longRunS;
    let session = build(long, longDay, longS);
    while (session.estimatedDurationS > capS && longS > stepS) {
      longS -= stepS;
      session = build(long, longDay, longS);
    }
    sessions.push(session);
  }
  qualityDays.forEach((day, i) => {
    // The time trial keeps its fixed 5 km: it is placed for recalibration, not sized to the week
    if (i === 0 && timeTrial?.index === frame.index) {
      sessions.push(build(getTemplate('time-trial-5k'), day, sideS, [timeTrial.reason]));
      return;
    }
    const sharpener = i === 0 && frame.isRaceWeek;
    // The sharpener may take what the other race-week runs leave at the easy floor
    const budgetS = sharpener
      ? volume.targetS - (otherRuns - 1) * MIN_EASY_RUN_S[req.runner.level]
      : sideS;
    const session = fitQuality(
      (t) => build(t, day, sideS, [], budgetS),
      sharpener ? getTemplate('sharpener') : select('quality'),
      candidatesFor(selectInput('quality')),
      budgetS,
    );
    if (session) {
      if (!UNROTATED.includes(session.templateId)) history.quality.push(session.templateId);
      sessions.push(session);
    } else {
      easyDays.push(day);
    }
  });
  const fitted = sessions.filter((s) => s.quality).length;
  if (fitted < qualityDays.length) {
    reasons.push({ code: 'QUALITY_FIT_TO_WEEK', params: { from: qualityDays.length, to: fitted } });
  }
  const usedS = sessions.reduce((sum, s) => sum + s.estimatedDurationS, 0);
  const floorS = MIN_EASY_RUN_S[req.runner.level];
  // A lone run before the race is a shakeout, never a long easy run
  const maxS = frame.isRaceWeek && runDays.length === 1 ? floorS : MAX_EASY_RUN_S[req.runner.level];
  const easyS = Math.min(
    maxS,
    Math.max(floorS, (volume.targetS - usedS) / Math.max(1, easyDays.length)),
  );
  // Split the week's easy time in whole rounding steps, so the runs do not all round one way
  const minSteps = Math.max(1, Math.round(floorS / stepS));
  const maxSteps = Math.max(minSteps, Math.round(maxS / stepS));
  const totalSteps = Math.min(
    easyDays.length * maxSteps,
    Math.max(easyDays.length * minSteps, Math.round((volume.targetS - usedS) / stepS)),
  );
  const baseSteps = Math.floor(totalSteps / Math.max(1, easyDays.length));
  easyDays.forEach((day, i) => {
    const steps = baseSteps + (i < totalSteps - baseSteps * easyDays.length ? 1 : 0);
    sessions.push(build(getTemplate('easy'), day, steps * stepS));
  });
  const finalRoles = { ...roles };
  for (const day of easyDays) finalRoles[day] = 'easy';
  return { sessions, easyS, reasons, roles: finalRoles };
}

function raceSession(req: RaceRequest, profile: Profile): RaceSession {
  const distanceM = distanceMetres(req.race.distance);
  return {
    kind: 'race',
    id: sessionId(req.race.date, 'race', 1),
    date: req.race.date,
    name: req.race.name ?? raceName(req.race.distance),
    distanceM,
    ...(profile.vdot === undefined
      ? {}
      : { targetTimeS: Math.round(predictRaceTimeS(profile.vdot, distanceM)) }),
    effort: 5,
    why: [{ code: 'RACE_DAY' }],
  };
}

function leadInSessions(
  req: RaceRequest,
  profile: Profile,
  leadIn: { start: IsoDate; end: IsoDate },
  firstWeek: WeekFrame,
  easyS: number,
): RunSession[] {
  const days: IsoDate[] = [];
  for (let d = leadIn.start; d <= leadIn.end; d = addDays(d, 1)) {
    if (req.runner.availableDays.includes(weekdayOf(d))) days.push(d);
  }
  return days.slice(0, Math.max(0, req.runner.runsPerWeek - 1)).map((date) => {
    if (!firstWeek.volume) {
      return runWalkSession({
        weekIndex: runWalkStartIndex(req.runner.canRunContinuouslyMinutes),
        date,
        slot: 1,
        longer: false,
        profile,
      });
    }
    const template = getTemplate('easy');
    return buildRunSession({
      template,
      date,
      slot: 1,
      targetS: easyS,
      progress: 0,
      isCutback: false,
      profile,
      why: [
        { code: 'SESSION_PURPOSE', params: { templateId: template.id, purpose: template.purpose } },
        { code: 'LEAD_IN_WEEK' },
      ],
    });
  });
}

function toWeek(
  index: number,
  startDate: IsoDate,
  phase: PhaseName,
  isCutback: boolean,
  sessions: Session[],
): Week {
  const sorted = [...sessions].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || Number(a.kind === 'strength') - Number(b.kind === 'strength'),
  );
  let durationS = 0;
  let distanceM: number | undefined = 0;
  for (const s of sorted) {
    if (s.kind === 'run') {
      durationS += s.estimatedDurationS;
      distanceM =
        distanceM === undefined || s.estimatedDistanceM === undefined
          ? undefined
          : distanceM + s.estimatedDistanceM;
    } else if (s.kind === 'race') {
      durationS += s.targetTimeS ?? 0;
      distanceM = distanceM === undefined ? undefined : distanceM + s.distanceM;
    }
  }
  return {
    index,
    startDate,
    phase,
    isCutback,
    plannedDurationS: durationS,
    ...(distanceM === undefined ? {} : { plannedDistanceM: distanceM }),
    sessions: sorted,
  };
}

function firstHard(roles: Roles | undefined): Weekday | undefined {
  return roles && WEEKDAYS.find((d) => isHard(roles[d]));
}

function generateRacePlan(req: RaceRequest): Plan {
  const { profile, warnings: profileWarnings } = buildProfile(req);
  const conversionPace = profile.conversionPace;
  if (conversionPace === undefined) {
    throw new InvalidRequestError('profile', 'a race plan needs a conversion pace');
  }
  const { leadIn, weekStarts } = planCalendar(req.startDate, req.race.date);
  const canRun = req.runner.canRunContinuouslyMinutes;
  const runWalkWeeks =
    canRun !== undefined && canRun < RACE_PLAN_CONTINUOUS_MIN
      ? runWalkWeeksNeeded(canRun, RACE_PLAN_CONTINUOUS_MIN)
      : 0;
  const { phases: calendarPhases, warnings: phaseWarnings } = racePhases(req, runWalkWeeks);
  const earlyRace = isEarlyWeekRace(req.race.date);
  const phases = earlyRace ? taperOneWeekEarlier(calendarPhases) : calendarPhases;
  const weekPhases = weekStarts.map((_, i) => {
    const phase = phases.find((p) => p.startWeek <= i + 1 && i + 1 <= p.endWeek);
    if (!phase) throw new PlanInvariantError('phaseTiling', i + 1, 'week has no phase');
    return phase.name;
  });

  // An early-week race week holds only the race; the taper factors go on the full weeks before it
  const runningPhases = weekPhases
    .filter((p) => p !== 'runWalk')
    .slice(0, earlyRace ? -1 : undefined);
  const offset = weekPhases.filter((p) => p === 'runWalk').length;
  const last = weekStarts.length - 1;
  const layoutReasons: Reason[] = [];
  const frames: WeekFrame[] = [];
  const race = raceSession(req, profile);
  const raceS = race.targetTimeS ?? 0;
  const addFrame = (i: number, volume: WeekVolume | undefined): void => {
    const start = weekStarts[i] as IsoDate;
    // Race week's volume includes the race. When the race and one shakeout at the easy floor
    // already outweigh it, the runs get nothing and shrink to short easy runs.
    const shakeoutOnly = raceS + MIN_EASY_RUN_S[req.runner.level] > (volume?.targetS ?? 0);
    const runsVolume =
      volume && i === last
        ? { ...volume, targetS: shakeoutOnly ? 0 : volume.targetS - raceS }
        : volume;
    const laid = layoutFrame(
      req,
      start,
      i + 1,
      weekPhases[i] as PhaseName,
      runsVolume,
      i === last,
      frames.at(-1)?.roles.sun,
    );
    frames.push(laid.frame);
    layoutReasons.push(...laid.reasons);
  };
  for (let i = 0; i < offset; i++) addFrame(i, undefined);

  // After run/walk weeks, volume picks up where the last run/walk week left off
  const lastRunWalk = frames[offset - 1];
  const stated = lastRunWalk ? undefined : statedStartVolume(req, conversionPace);
  if (stated) layoutReasons.push(...stated.reasons);
  const startVolumeS =
    stated?.startS ??
    runWalkSessions(req, profile, frames[offset - 1] as WeekFrame).reduce(
      (sum, s) => sum + s.estimatedDurationS,
      0,
    );
  const curve = volumeCurve({
    phases: runningPhases,
    distance: nearestStandard(req.race.distance),
    level: req.runner.level,
    style: req.style,
    injuryHistory: req.runner.injuryHistory,
    startVolumeS,
    ...(req.fitness.longestRunKm === undefined
      ? {}
      : { longestRunS: req.fitness.longestRunKm * conversionPace }),
    conversionPace,
    otherRunsCapS: otherRunsCapS(req),
  });
  if (curve.some((w) => w.limitedByRuns)) {
    layoutReasons.push({
      code: 'VOLUME_LIMITED_BY_RUNS',
      params: { runsPerWeek: req.runner.runsPerWeek },
    });
  }
  for (let i = offset; i < weekStarts.length; i++) {
    const volume = curve[i - offset];
    if (volume) addFrame(i, volume);
    // An early-week race week holds only the race, so the curve stops before it
    else if (earlyRace && i === last) addFrame(i, { targetS: 0, longRunS: 0, isCutback: false });
    else throw new PlanInvariantError('phaseTiling', i + 1, 'week has no volume');
  }

  const trialS = buildRunSession({
    template: getTemplate('time-trial-5k'),
    date: req.startDate,
    slot: 1,
    targetS: 1,
    progress: 0,
    isCutback: false,
    profile,
    why: [],
  }).estimatedDurationS;
  const floorS = MIN_EASY_RUN_S[req.runner.level];
  // The trial fits when it, the long run and the other runs at the easy floor fit the week
  const trialFits = (frame: WeekFrame): boolean => {
    const volume = frame.volume;
    if (!volume) return false;
    const runs = WEEKDAYS.filter((d) => frame.roles[d] !== 'rest' && frame.roles[d] !== 'race');
    const hasLong = volume.longRunS > 0 && runs.some((d) => frame.roles[d] === 'long');
    const others = runs.length - (hasLong ? 1 : 0) - 1;
    return trialS + (hasLong ? volume.longRunS : 0) + others * floorS <= volume.targetS;
  };
  const placement = timeTrialWeek(frames, profile, trialFits);
  const timeTrial = placement && 'index' in placement ? placement : undefined;
  if (placement && 'skipped' in placement) layoutReasons.push(placement.skipped);
  const history: History = { quality: [], long: [] };
  const strengthReasons: Reason[] = [];

  const runWeeks = frames.map((frame) => {
    const result = runSessions(req, profile, frames, frame, timeTrial, history);
    layoutReasons.push(...result.reasons);
    return result;
  });
  const firstEasyS = runWeeks[0]?.easyS ?? MIN_EASY_RUN_S[req.runner.level];

  const weeks = frames.map((frame, i): Week => {
    const { sessions: runs, roles } = runWeeks[i] as (typeof runWeeks)[number];
    const strength = placeStrength({
      roles,
      // The lead-in before week 1 holds easy runs only, never a long run
      prevWeekLastRole: runWeeks[i - 1]?.roles.sun,
      nextWeekFirstHard: firstHard(runWeeks[i + 1]?.roles),
      prefs: req.strength,
      phase: frame.phase,
      isCutback: frame.volume?.isCutback ?? false,
      isRaceWeek: frame.isRaceWeek,
      weekStart: frame.startDate,
    });
    strengthReasons.push(...strength.reasons);
    return toWeek(frame.index, frame.startDate, frame.phase, frame.volume?.isCutback ?? false, [
      ...runs,
      ...strength.sessions,
      ...(frame.isRaceWeek ? [race] : []),
    ]);
  });

  const [firstFrame] = frames;
  if (leadIn && firstFrame) {
    const runs = leadInSessions(req, profile, leadIn, firstFrame, firstEasyS);
    weeks.unshift(toWeek(0, leadIn.start, 'leadIn', false, runs));
  }

  const plan: Plan = {
    engineVersion: ENGINE_VERSION,
    request: req,
    profile,
    phases,
    weeks,
    warnings: [
      ...profileWarnings,
      ...phaseWarnings,
      ...(req.runner.injuryHistory ? [{ code: 'INJURY_GROWTH_REDUCED' } as const] : []),
      ...layoutReasons,
      ...strengthReasons,
    ],
    openEnded: false,
    nextPlan: {
      kind: 'recovery',
      startDate: addDays(req.race.date, 1),
      runner: req.runner,
      fitness: req.fitness,
      style: req.style,
      strength: req.strength,
      recoveringFrom: { distance: req.race.distance, date: req.race.date },
    },
  };
  checkPlan(plan);
  return plan;
}

export function generatePlan(request: unknown): Plan {
  const req = validateRequest(request);
  if (req.kind !== 'race') throw new InvalidRequestError('kind', 'not yet supported');
  return generateRacePlan(req);
}
