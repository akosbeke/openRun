import { checkPlan, PLAN_WIDE } from './checks.js';
import { addDays, daysBetween, mondayOf, WEEKDAYS, weekdayOf } from './dates.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { raceForecast } from './forecast.js';
import { candidatesFor, getTemplate, selectTemplate, sessionPurpose } from './library.js';
import type { Template } from './library.js';
import {
  isEarlyWeekRace,
  leadInPhase,
  nearestStandard,
  planCalendar,
  racePhases,
} from './phases.js';
import { buildProfile, fitnessBasis } from './profile.js';
import { inWeek } from './reasons.js';
import {
  easyWalkSession,
  runWalkSession,
  runWalkStartIndex,
  runWalkWeeksNeeded,
} from './runwalk.js';
import { isHardRole, layoutWeek, qualityCount } from './skeleton.js';
import type { Role } from './skeleton.js';
import { SESSION_ORDER, buildRunSession, easyStepS, sessionId } from './steps.js';
import type { SessionInput } from './steps.js';
import { placeStrength } from './strength.js';
import {
  BASE_EASY_VARIANTS,
  BASE_OPEN_ENDED_WEEKS,
  ESTIMATED_TIME_TRIAL_WEEKS,
  GOAL_ROUNDING,
  LEVEL_LIMITS,
  LOADED_PHASES,
  LOW_FREQUENCY_MAX_QUALITY,
  LOW_FREQUENCY_RUNS,
  MAX_EASY_RUN_S,
  MIN_EASY_RUN_S,
  PRE_RACE_EASY_DAYS_OUT,
  PRE_RACE_REST_DAYS,
  QUALITY_CAPACITY_S,
  MIN_SIZED_QUALITY_S,
  QUALITY_FIT_STEP,
  RACE_PLAN_CONTINUOUS_MIN,
  RECOVERY_LAST_WEEK_STRIDES,
  RECOVERY_REST_DAYS,
  RECOVERY_WEEKS,
  RUN_WALK_MAX_RUNS,
  RUN_WALK_NEXT_BASE_WEEKS,
  RUN_WALK_TABLE,
  START_VOLUME_FACTOR,
  TIME_TRIAL_MIN_LOADED_WEEKS,
} from './tables.js';
import type {
  DistanceUnit,
  IsoDate,
  PhaseName,
  Plan,
  PlanRequest,
  Profile,
  RaceSession,
  Reason,
  Runner,
  RunSession,
  Session,
  Style,
  TemplateId,
  Week,
  Weekday,
} from './types.js';
import { validateRequest } from './validate.js';
import { distanceMetres, predictRaceTimeS } from './vdot.js';
import { preRaceKm, volumeCurve } from './volumes.js';
import type { WeekVolume } from './volumes.js';

// Also raised when an operation gives another result, so an older server asks for its update
export const ENGINE_VERSION = '0.8.8';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
type RunWalkRequest = Extract<PlanRequest, { kind: 'runWalk' }>;
type BaseRequest = Extract<PlanRequest, { kind: 'base' }>;
type RecoveryRequest = Extract<PlanRequest, { kind: 'recovery' }>;
type Roles = Record<Weekday, Role>;
type PlanPhase = Plan['phases'][number];

export interface GenerateOptions {
  // Caps a loaded week's run budget, by week index; cutback and taper weeks follow the capped weeks
  readonly ceilingS?: (weekIndex: number) => number | undefined;
  // The role of the Sunday before a week, by week index, in place of the previous week's
  readonly previousSunday?: (weekIndex: number) => Role | undefined;
  // The style in effect for a week, by week index; undefined means the request's style
  readonly styleOn?: (weekIndex: number) => Style | undefined;
  // The unit in effect for a week, by week index; undefined means the request's unit
  readonly unitOn?: (weekIndex: number) => DistanceUnit | undefined;
  // Only some of the weeks are kept, so the caller checks the plan it puts them in. The others need
  // not fit them: previousSunday can stand for another week than the one made here
  readonly partial?: boolean;
}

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
const dateOf = (weekStart: IsoDate, day: Weekday): IsoDate =>
  addDays(weekStart, WEEKDAYS.indexOf(day));

function styleFor(req: PlanRequest, styleOn: GenerateOptions['styleOn'], weekIndex: number): Style {
  return styleOn?.(weekIndex) ?? req.style;
}

function unitFor(
  req: PlanRequest,
  unitOn: GenerateOptions['unitOn'],
  weekIndex: number,
): DistanceUnit {
  return unitOn?.(weekIndex) ?? req.unit ?? 'km';
}

// What the runs besides the long run can hold: the most quality sessions a week can carry at a
// short quality length, the rest at the longest easy run
function otherRunsCapS(runner: Runner, maxQuality: number): number {
  const { level, runsPerWeek } = runner;
  const others = runsPerWeek - 1;
  const lowFrequency = runsPerWeek <= LOW_FREQUENCY_RUNS ? LOW_FREQUENCY_MAX_QUALITY : Infinity;
  const quality = Math.min(maxQuality, lowFrequency, others);
  return quality * QUALITY_CAPACITY_S + (others - quality) * MAX_EASY_RUN_S[level];
}

// The stated longest run caps the first long run, but never below one easy run of the plan
function longestRunS(req: PlanRequest, conversionPace: number): { longestRunS?: number } {
  const km = req.fitness.longestRunKm;
  if (km === undefined) return {};
  return { longestRunS: Math.max(km * conversionPace, MIN_EASY_RUN_S[req.runner.level]) };
}

function givenKm(req: PlanRequest): { km: number; stated: boolean } {
  const current = req.fitness.weeklyVolumeKm;
  return current === undefined
    ? { km: LEVEL_LIMITS[req.runner.level].defaultStartKm, stated: false }
    : { km: current, stated: true };
}

// The weekly volume to start from: a share of the given volume, capped by the level
function startKm(req: PlanRequest): number {
  const given = givenKm(req);
  return given.stated
    ? Math.min(START_VOLUME_FACTOR * given.km, LEVEL_LIMITS[req.runner.level].startCapKm)
    : given.km;
}

// A weekly volume in km, raised to what the week's runs need at the easy floor; returns seconds.
// A raise past the volume the runner gave (`from`) is reported.
function statedStartVolume(
  runner: Runner,
  km: number,
  conversionPace: number,
  from: { km: number; stated: boolean },
): { startS: number; reasons: Reason[] } {
  const { level, runsPerWeek } = runner;
  const floorS = runsPerWeek * MIN_EASY_RUN_S[level];
  if (km * conversionPace >= floorS) return { startS: km * conversionPace, reasons: [] };
  const toKm = (n: number) => Math.round(n * 10) / 10;
  const raisedKm = floorS / conversionPace;
  return {
    startS: floorS,
    reasons:
      raisedKm > from.km
        ? [
            {
              code: 'START_VOLUME_RAISED',
              params: { fromKm: toKm(from.km), toKm: toKm(raisedKm), stated: from.stated },
            },
          ]
        : [],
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

// Days of the week starting weekStart that fall on or within the rest days after a raced distance
function recoveryRestRoles(req: RecoveryRequest, weekStart: IsoDate): Partial<Roles> {
  const { date, distance } = req.recoveringFrom;
  const restDays = RECOVERY_REST_DAYS[nearestStandard(distance)];
  const fixed: Partial<Roles> = {};
  for (const day of WEEKDAYS) {
    if (daysBetween(date, dateOf(weekStart, day)) <= restDays) fixed[day] = 'rest';
  }
  return fixed;
}

function fixedRoles(req: PlanRequest, weekStart: IsoDate): Partial<Roles> {
  if (req.kind === 'race') return raceDayRoles(req.race.date, req.runner.availableDays, weekStart);
  if (req.kind === 'recovery') return recoveryRestRoles(req, weekStart);
  return {};
}

const maxRuns = (req: PlanRequest): number =>
  req.kind === 'runWalk'
    ? Math.min(req.runner.runsPerWeek, RUN_WALK_MAX_RUNS)
    : req.runner.runsPerWeek;

function taperOneWeekEarlier(phases: readonly PlanPhase[]): PlanPhase[] {
  const moved = phases.map((p, i) => {
    if (p.name === 'taper') return { ...p, startWeek: p.startWeek - 1 };
    return phases[i + 1]?.name === 'taper' ? { ...p, endWeek: p.endWeek - 1 } : p;
  });
  return moved.filter((p) => p.endWeek >= p.startWeek);
}

// `quality` overrides the phase's quality count. `trialS` marks a week whose one quality slot
// holds a time trial of that length: the trial may take any run besides the long run.
export function layoutFrame(
  req: PlanRequest,
  startDate: IsoDate,
  index: number,
  phase: PhaseName,
  volume: WeekVolume | undefined,
  isRaceWeek: boolean,
  previousSunday: Role | undefined,
  {
    quality: qualityOverride,
    trialS,
    difficulty,
  }: { quality?: number; trialS?: number; difficulty: Style['difficulty'] },
): { frame: WeekFrame; reasons: Reason[] } {
  const { runner } = req;
  const quality =
    qualityOverride ??
    qualityCount({
      difficulty,
      level: runner.level,
      runsPerWeek: runner.runsPerWeek,
      phase,
      isCutback: volume?.isCutback ?? false,
      weekNumber: index,
      maxQuality: LEVEL_LIMITS[runner.level].maxQuality,
    });
  const fixed = fixedRoles(req, startDate);
  const open = runner.availableDays.filter((d) => fixed[d] !== 'rest' && fixed[d] !== 'race');
  const hasRace = Object.values(fixed).includes('race');
  // The rest days before an early-week race spill into the week before it and may take the long-run
  // day; the long run then moves to the first open day. So does a Monday long run after a hard
  // Sunday, which only a regeneration on new days can leave before a week.
  const afterHardSunday = previousSunday !== undefined && isHardRole(previousSunday);
  const blocked = (d: Weekday) => fixed[d] !== undefined || (afterHardSunday && d === 'mon');
  const longRunDay =
    hasRace || !blocked(runner.longRunDay)
      ? runner.longRunDay
      : (open.find((d) => !blocked(d)) ?? runner.longRunDay);
  const planned = Math.min(maxRuns(req), open.length + (hasRace ? 1 : 0));
  const runs = volume
    ? runsThatFit(volume, planned, fixed, MIN_EASY_RUN_S[runner.level], trialS)
    : planned;
  const layout = layoutWeek({
    availableDays: runner.availableDays,
    runs,
    longRunDay,
    // Outside race week keep at least one easy run besides the long run and the quality sessions,
    // to take up the week's remaining time
    quality: hasRace || trialS !== undefined ? quality : Math.min(quality, Math.max(0, runs - 2)),
    fixed,
    ...(previousSunday ? { previousSunday } : {}),
    ...(volume?.longRunS === 0 ? { longRun: false } : {}),
    ...(req.kind === 'runWalk' ? { spread: true } : {}),
  });
  const reasons: Reason[] =
    runs < planned
      ? [{ code: 'RUNS_REDUCED', params: { from: planned, to: runs, week: index } }]
      : [];
  const frame: WeekFrame = {
    index,
    startDate,
    phase,
    ...(volume ? { volume } : {}),
    roles: layout.roles,
    isRaceWeek,
  };
  return { frame, reasons: [...reasons, ...layout.reasons.map((r) => inWeek(r, index))] };
}

// The most runs, up to planned, whose runs besides the long run, at the easy floor, overshoot the
// week by at most half a rounding step; never fewer than the fixed days and the long run, and
// always one other run, even when that run alone overshoots
function runsThatFit(
  volume: WeekVolume,
  planned: number,
  fixed: Partial<Roles>,
  floorS: number,
  trialS?: number, // one of the other runs is a time trial of this length
): number {
  const hasRace = Object.values(fixed).includes('race');
  const longS = hasRace ? 0 : volume.longRunS;
  // The fixed days stay, and so does the long run
  const minRuns = Object.values(fixed).filter((r) => r !== 'rest').length + (longS > 0 ? 1 : 0);
  const others = (n: number) => n - (hasRace ? 1 : 0) - (longS > 0 ? 1 : 0);
  let runs = planned;
  const overshootS = (n: number) =>
    others(n) * floorS + (trialS === undefined ? 0 : trialS - floorS) - (volume.targetS - longS);
  while (runs > minRuns && others(runs) > 1 && overshootS(runs) > GOAL_ROUNDING.timeS / 2) {
    runs--;
  }
  return runs;
}

// The largest progress, in QUALITY_FIT_STEP steps down to 0, whose session fits the time budget
// (progress 0 if none fits). A session sized by time ignores progress: its size steps down instead, as
// the warm-up and cool-down come on top of it
export function fitToBudget(input: SessionInput, budgetS: number): RunSession {
  let session = buildRunSession(input);
  if (input.template.params.kind === 'mixed') {
    const stepS = easyStepS(input.profile, input.unit) / 2;
    let { targetS } = input;
    while (session.estimatedDurationS > budgetS && targetS - stepS >= MIN_SIZED_QUALITY_S) {
      targetS -= stepS;
      session = buildRunSession({ ...input, targetS });
    }
    return session;
  }
  for (let progress = input.progress; session.estimatedDurationS > budgetS && progress > 0;) {
    progress = Math.max(0, progress - QUALITY_FIT_STEP);
    session = buildRunSession({ ...input, progress });
  }
  return session;
}

function hasQualitySlot(frame: WeekFrame | undefined): boolean {
  return frame !== undefined && WEEKDAYS.some((d) => frame.roles[d] === 'quality');
}

type TimeTrialPlacement =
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
    if (LOADED_PHASES.includes(frame.phase) && !cutback) loaded++;
  }
  if (candidates.length === 0) return undefined;
  const placed = candidates.find((c) => fits(c.frame));
  return placed
    ? { index: placed.frame.index, reason: placed.reason }
    : {
        skipped: { code: 'TIME_TRIAL_SKIPPED', params: { week: candidates[0]?.frame.index ?? 0 } },
      };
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

function runWalkSessions(req: PlanRequest, profile: Profile, frame: WeekFrame): RunSession[] {
  const row = runWalkStartIndex(req.runner.canRunContinuouslyMinutes) + frame.index - 1;
  const sessions = WEEKDAYS.filter(
    (d) => frame.roles[d] === 'long' || frame.roles[d] === 'easy',
  ).map((d) =>
    runWalkSession({
      weekIndex: row,
      date: dateOf(frame.startDate, d),
      slot: 1,
      longer: frame.roles[d] === 'long',
      profile,
    }),
  );
  // A run/walk plan's run day beyond its running sessions becomes an easy walk
  const walkDay =
    req.kind === 'runWalk' && req.runner.runsPerWeek > RUN_WALK_MAX_RUNS
      ? req.runner.availableDays.find((d) => frame.roles[d] === 'rest')
      : undefined;
  if (walkDay) {
    sessions.push(easyWalkSession({ date: dateOf(frame.startDate, walkDay), slot: 1, profile }));
  }
  return sessions;
}

// Templates for a week's easy days, in order: a base week turns one into its weekly variant; a
// recovery plan alternates recovery and easy runs and ends its last week with strides
function easyDayTemplates(
  req: PlanRequest,
  frame: WeekFrame,
  days: readonly Weekday[],
  isLastWeek: boolean,
): { day: Weekday; template: Template }[] {
  const open = (id: TemplateId) => getTemplate(id).minLevel <= req.runner.level;
  const variants = BASE_EASY_VARIANTS.filter(open);
  const variant = variants[(frame.index - 1) % variants.length];
  const strides = isLastWeek && days.length > 1 && open(RECOVERY_LAST_WEEK_STRIDES);
  const idOf = (i: number): TemplateId => {
    if (frame.phase === 'base') return i === 0 && variant ? variant : 'easy';
    if (req.kind !== 'recovery') return 'easy';
    if (strides && i === days.length - 1) return RECOVERY_LAST_WEEK_STRIDES;
    return i % 2 === 0 ? 'recovery-run' : 'easy';
  };
  return days.map((day, i) => ({ day, template: getTemplate(idOf(i)) }));
}

function runSessions(
  req: PlanRequest,
  profile: Profile,
  frames: readonly WeekFrame[],
  frame: WeekFrame,
  timeTrials: ReadonlyMap<number, Reason>,
  history: History,
  ceilingM: number,
  unit: DistanceUnit,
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
        why: [sessionPurpose(template, unit), ...weekWhy, ...extra],
        unit,
      },
      template.quality ? budgetS : Infinity,
    );
  const selectInput = (role: 'quality' | 'long') => ({
    role,
    phase,
    ...(req.kind === 'race' ? { distance: nearestStandard(req.race.distance) } : {}),
    level: req.runner.level,
    elevation: req.kind === 'race' ? req.race.elevation : ('flat' as const),
    planBy: profile.planBy,
    isCutback,
    weekNumber: frame.index,
  });
  const select = (role: 'quality' | 'long'): Template =>
    selectTemplate({ ...selectInput(role), history: history[role] });

  const sessions: RunSession[] = [];
  const reasons: Reason[] = [];
  const easyDays = [...plainDays];
  let longRunS = 0;
  const stepS = easyStepS(profile, unit);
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
    longRunS = session.estimatedDurationS;
  }
  const trialReason = timeTrials.get(frame.index);
  qualityDays.forEach((day, i) => {
    // The time trial keeps its fixed 5 km: it is placed for recalibration, not sized to the week
    if (i === 0 && trialReason) {
      sessions.push(build(getTemplate('time-trial-5k'), day, sideS, [trialReason]));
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
    reasons.push({
      code: 'QUALITY_FIT_TO_WEEK',
      params: { from: qualityDays.length, to: fitted, week: frame.index },
    });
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
  const extraSteps = totalSteps - baseSteps * easyDays.length;
  const slots = easyDayTemplates(req, frame, easyDays, frame === frames.at(-1)).map(
    ({ day, template }, i) => {
      const steps = baseSteps + (i < extraSteps ? 1 : 0);
      return { day, template, steps, session: build(template, day, steps * stepS) };
    },
  );
  // A base plan's ceiling caps the week: the longest easy run gives up a step until the week
  // fits, as long as the long run keeps within its share
  const total = (measure: (s: RunSession) => number) =>
    [...sessions, ...slots.map((e) => e.session)].reduce((sum, s) => sum + measure(s), 0);
  const shareCap = LEVEL_LIMITS[req.runner.level].longRunShareCap;
  const overCeiling = () => total((s) => s.estimatedDistanceM ?? 0) > ceilingM;
  // Shortens a run unless that takes the long run past its share; returns whether it did
  const shorten = (slot: (typeof slots)[number], steps: number): boolean => {
    const before = { ...slot };
    slot.steps -= steps;
    slot.session = build(slot.template, slot.day, slot.steps * stepS);
    if (longRunS / total((s) => s.estimatedDurationS) <= shareCap) return true;
    Object.assign(slot, before);
    return false;
  };
  // In miles the easy part of a run with reps rounds too: half a step less turns up into down.
  // Such a run may end under the easy floor (MIN_EASY_RUN_S), on purpose: the ceiling comes first
  for (const slot of slots) {
    const roundedUp =
      slot.template.params.kind === 'easyWithReps' &&
      slot.session.estimatedDurationS > slot.steps * stepS;
    if (unit === 'mi' && roundedUp && overCeiling()) shorten(slot, 0.5);
  }
  while (overCeiling()) {
    const most = slots.reduce<(typeof slots)[number] | undefined>(
      (a, b) => (a && a.steps >= b.steps ? a : b),
      undefined,
    );
    if (!most || most.steps - 1 < minSteps || !shorten(most, 1)) break;
  }
  sessions.push(...slots.map((e) => e.session));
  const finalRoles = { ...roles };
  for (const day of easyDays) finalRoles[day] = 'easy';
  return { sessions, easyS, reasons, roles: finalRoles };
}

// A distance far from any standard race may have no predicted time at the runner's VDOT
export function predictedRaceS(vdot: number, distanceM: number): number {
  try {
    return predictRaceTimeS(vdot, distanceM);
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      throw new InvalidRequestError(
        'race.distance',
        `has no race time at your fitness: ${e.message}`,
        { code: 'race-time-unknown' },
      );
    }
    throw e;
  }
}

export function raceSession(req: RaceRequest, profile: Profile): RaceSession {
  const distanceM = distanceMetres(req.race.distance);
  if (profile.vdot === undefined) {
    throw new PlanInvariantError('raceDay', PLAN_WIDE, 'a race plan needs a predicted race time');
  }
  // Predicting first names the race distance when it has no time at this fitness
  const targetTimeS = Math.round(predictedRaceS(profile.vdot, distanceM));
  const basisDate = fitnessBasis(req)?.date ?? req.startDate;
  const name = req.race.name?.trim();
  const { fastS, slowS, weeks } = raceForecast({
    vdot: profile.vdot,
    estimated: profile.vdotEstimated,
    level: req.runner.level,
    basisDate,
    raceDate: req.race.date,
    distanceM,
  });
  return {
    kind: 'race',
    id: sessionId(req.race.date, 'race', 1),
    date: req.race.date,
    ...(name && { name }),
    distanceM,
    targetTimeS,
    ...(req.race.goalTimeS !== undefined && { goalTimeS: req.race.goalTimeS }),
    forecast: { fastS, slowS },
    effort: 5,
    why: [{ code: 'RACE_DAY' }, { code: 'RACE_FORECAST', params: { weeks } }],
  };
}

function leadInSessions(
  req: PlanRequest,
  profile: Profile,
  leadIn: { start: IsoDate; end: IsoDate },
  firstWeek: WeekFrame,
  easyS: number,
  unit: DistanceUnit,
): RunSession[] {
  const rest = req.kind === 'recovery' ? recoveryRestRoles(req, mondayOf(leadIn.start)) : {};
  const days: IsoDate[] = [];
  for (let d = leadIn.start; d <= leadIn.end; d = addDays(d, 1)) {
    const day = weekdayOf(d);
    if (req.runner.availableDays.includes(day) && rest[day] === undefined) days.push(d);
  }
  return days.slice(0, Math.max(0, maxRuns(req) - 1)).map((date) => {
    if (!firstWeek.volume) {
      return runWalkSession({
        weekIndex: runWalkStartIndex(req.runner.canRunContinuouslyMinutes),
        date,
        slot: 1,
        longer: false,
        profile,
      });
    }
    const template = getTemplate(req.kind === 'recovery' ? 'recovery-run' : 'easy');
    return buildRunSession({
      template,
      date,
      slot: 1,
      targetS: easyS,
      progress: 0,
      isCutback: false,
      profile,
      why: [sessionPurpose(template, unit), { code: 'LEAD_IN_WEEK' }],
      unit,
    });
  });
}

export const sortSessions = (sessions: readonly Session[]): Session[] =>
  [...sessions].sort(
    (a, b) => a.date.localeCompare(b.date) || SESSION_ORDER[a.kind] - SESSION_ORDER[b.kind],
  );

export function weekTotals(sessions: readonly Session[]): {
  plannedDurationS: number;
  plannedDistanceM?: number;
} {
  let durationS = 0;
  let distanceM: number | undefined = 0;
  for (const s of sessions) {
    if (s.kind === 'run') {
      durationS += s.estimatedDurationS;
      distanceM =
        distanceM === undefined || s.estimatedDistanceM === undefined
          ? undefined
          : distanceM + s.estimatedDistanceM;
    } else if (s.kind === 'race' || s.kind === 'tuneUp') {
      durationS += s.targetTimeS;
      distanceM = distanceM === undefined ? undefined : distanceM + s.distanceM;
    }
  }
  return {
    plannedDurationS: durationS,
    ...(distanceM === undefined ? {} : { plannedDistanceM: distanceM }),
  };
}

// The week with other sessions: sorted, its totals made again
export function withSessions(week: Week, sessions: readonly Session[]): Week {
  // weekTotals leaves the distance out when a session has none
  const { index, startDate, phase, isCutback, adjustment } = week;
  const sorted = sortSessions(sessions);
  return {
    index,
    startDate,
    phase,
    isCutback,
    ...(adjustment && { adjustment }),
    ...weekTotals(sorted),
    sessions: sorted,
  };
}

function toWeek(
  index: number,
  startDate: IsoDate,
  phase: PhaseName,
  isCutback: boolean,
  sessions: Session[],
): Week {
  const sorted = sortSessions(sessions);
  const totals = weekTotals(sorted);
  return {
    index,
    startDate,
    phase,
    isCutback,
    ...totals,
    sessions: sorted,
  };
}

function firstHard(roles: Roles | undefined): Weekday | undefined {
  return roles && WEEKDAYS.find((d) => isHardRole(roles[d]));
}

function buildWeeks(
  req: PlanRequest,
  profile: Profile,
  frames: readonly WeekFrame[],
  timeTrials: ReadonlyMap<number, Reason>,
  leadIn: { start: IsoDate; end: IsoDate } | undefined,
  {
    race,
    ceilingM = Infinity,
    previousSunday,
    unitOn,
  }: { race?: RaceSession; ceilingM?: number } & Pick<
    GenerateOptions,
    'previousSunday' | 'unitOn'
  > = {},
): { weeks: Week[]; runReasons: Reason[]; strengthReasons: Reason[] } {
  const history: History = { quality: [], long: [] };
  const runWeeks = frames.map((frame) => ({
    frame,
    ...runSessions(
      req,
      profile,
      frames,
      frame,
      timeTrials,
      history,
      ceilingM,
      unitFor(req, unitOn, frame.index),
    ),
  }));
  const runReasons = runWeeks.flatMap((w) => w.reasons);
  const firstEasyS = runWeeks[0]?.easyS ?? MIN_EASY_RUN_S[req.runner.level];

  const weeks: Week[] = [];
  const strengthReasons: Reason[] = [];
  for (const [i, { frame, sessions: runs, roles }] of runWeeks.entries()) {
    // No session at all on the rest days after a race
    const rest = req.kind === 'recovery' ? recoveryRestRoles(req, frame.startDate) : {};
    const strength = placeStrength({
      roles,
      // Week 1 has no previous run week; the lead-in never holds a long run, so nothing precedes it
      prevWeekLastRole: previousSunday?.(frame.index) ?? runWeeks[i - 1]?.roles.sun,
      nextWeekFirstHard: firstHard(runWeeks[i + 1]?.roles),
      prefs: {
        ...req.strength,
        availableDays: req.strength.availableDays.filter((d) => rest[d] === undefined),
      },
      phase: frame.phase,
      isCutback: frame.volume?.isCutback ?? false,
      isRaceWeek: frame.isRaceWeek,
      weekStart: frame.startDate,
    });
    strengthReasons.push(...strength.reasons.map((r) => inWeek(r, frame.index)));
    weeks.push(
      toWeek(frame.index, frame.startDate, frame.phase, frame.volume?.isCutback ?? false, [
        ...runs,
        ...strength.sessions,
        ...(frame.isRaceWeek && race ? [race] : []),
      ]),
    );
  }

  const [firstFrame] = frames;
  if (leadIn && firstFrame) {
    const runs = leadInSessions(
      req,
      profile,
      leadIn,
      firstFrame,
      firstEasyS,
      unitFor(req, unitOn, 0),
    );
    // A recovery lead-in that falls on the rest days after the race holds nothing, so it is left out
    if (runs.length > 0 || req.kind !== 'recovery') {
      weeks.unshift(toWeek(0, leadIn.start, leadInPhase(req.kind), false, runs));
    }
  }
  return { weeks, runReasons, strengthReasons };
}

// The lead-in and Monday week starts of `weeks` full weeks from startDate
function calendarOf(
  startDate: IsoDate,
  weeks: number,
): { leadIn?: { start: IsoDate; end: IsoDate }; weekStarts: IsoDate[] } {
  const firstMonday = mondayOf(addDays(startDate, 6));
  return planCalendar(startDate, addDays(firstMonday, 7 * (weeks - 1)));
}

function requireConversionPace(profile: Profile): number {
  if (profile.conversionPace === undefined) {
    throw new InvalidRequestError('profile', 'a running plan needs a conversion pace');
  }
  return profile.conversionPace;
}

function trialDurationS(profile: Profile, date: IsoDate, unit: DistanceUnit): number {
  return buildRunSession({
    template: getTemplate('time-trial-5k'),
    date,
    slot: 1,
    targetS: 1,
    progress: 0,
    isCutback: false,
    profile,
    why: [],
    unit,
  }).estimatedDurationS;
}

// The trial fits when it, the long run and the other runs at the easy floor fit the week
function trialFitter(
  profile: Profile,
  runner: Runner,
  date: IsoDate,
  unitAt: (weekIndex: number) => DistanceUnit,
): (frame: WeekFrame) => boolean {
  const floorS = MIN_EASY_RUN_S[runner.level];
  return (frame) => {
    const volume = frame.volume;
    if (!volume) return false;
    const runs = WEEKDAYS.filter((d) => frame.roles[d] !== 'rest' && frame.roles[d] !== 'race');
    const hasLong = volume.longRunS > 0 && runs.some((d) => frame.roles[d] === 'long');
    const others = runs.length - (hasLong ? 1 : 0) - 1;
    const trialS = trialDurationS(profile, date, unitAt(frame.index));
    return trialS + (hasLong ? volume.longRunS : 0) + others * floorS <= volume.targetS;
  };
}

function generateRacePlan(req: RaceRequest, options: GenerateOptions): Plan {
  const unitAt = (weekIndex: number) => unitFor(req, options.unitOn, weekIndex);
  const { profile, warnings: profileWarnings } = buildProfile(req);
  const conversionPace = requireConversionPace(profile);
  const canRun = req.runner.canRunContinuouslyMinutes;
  const runWalkWeeks =
    canRun !== undefined && canRun < RACE_PLAN_CONTINUOUS_MIN
      ? runWalkWeeksNeeded(canRun, RACE_PLAN_CONTINUOUS_MIN)
      : 0;
  // racePhases rejects a plan of the wrong length before the calendar is built
  const { phases: calendarPhases, warnings: phaseWarnings } = racePhases(req, runWalkWeeks);
  const { leadIn, weekStarts } = planCalendar(req.startDate, req.race.date);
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
  const addFrame = (i: number, volume: WeekVolume | undefined): void => {
    const start = weekStarts[i] as IsoDate;
    // Race week's volume includes the race. What is left for the runs may be less than one easy
    // run at the floor, or nothing; either way the runs shrink to short easy runs.
    const runsVolume =
      volume && i === last
        ? { ...volume, targetS: Math.max(0, volume.targetS - race.targetTimeS) }
        : volume;
    const laid = layoutFrame(
      req,
      start,
      i + 1,
      weekPhases[i] as PhaseName,
      runsVolume,
      i === last,
      options.previousSunday?.(i + 1) ?? frames.at(-1)?.roles.sun,
      { difficulty: styleFor(req, options.styleOn, i + 1).difficulty },
    );
    frames.push(laid.frame);
    layoutReasons.push(...laid.reasons);
  };
  for (let i = 0; i < offset; i++) addFrame(i, undefined);

  // After run/walk weeks, volume picks up where the last run/walk week left off
  const lastRunWalk = frames[offset - 1];
  let startVolumeS: number;
  if (lastRunWalk) {
    startVolumeS = runWalkSessions(req, profile, lastRunWalk).reduce(
      (sum, s) => sum + s.estimatedDurationS,
      0,
    );
  } else {
    const stated = statedStartVolume(req.runner, startKm(req), conversionPace, givenKm(req));
    layoutReasons.push(...stated.reasons);
    startVolumeS = stated.startS;
  }
  const curve = volumeCurve({
    phases: runningPhases,
    distance: nearestStandard(req.race.distance),
    level: req.runner.level,
    style: req.style,
    injuryHistory: req.runner.injuryHistory,
    startVolumeS,
    // A longest run stated before the run/walk weeks no longer describes the runner after them
    ...(lastRunWalk ? {} : longestRunS(req, conversionPace)),
    conversionPace,
    otherRunsCapS: otherRunsCapS(req.runner, LEVEL_LIMITS[req.runner.level].maxQuality),
    weekCeilingS: (i) => options.ceilingS?.(i + offset + 1),
    styleAt: (i) => styleFor(req, options.styleOn, i + offset + 1),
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

  const placement = timeTrialWeek(
    frames,
    profile,
    trialFitter(profile, req.runner, req.startDate, unitAt),
  );
  const timeTrials = new Map<number, Reason>();
  if (placement && 'index' in placement) timeTrials.set(placement.index, placement.reason);
  if (placement && 'skipped' in placement) layoutReasons.push(placement.skipped);

  const { weeks, runReasons, strengthReasons } = buildWeeks(
    req,
    profile,
    frames,
    timeTrials,
    leadIn,
    { race, ...options },
  );
  return {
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
      ...runReasons,
      ...strengthReasons,
    ],
    openEnded: false,
    nextPlan: {
      kind: 'recovery',
      startDate: addDays(req.race.date, 1),
      runner: req.runner,
      // The recovery and the base after it are sized from the volume the plan built up to
      fitness: {
        ...req.fitness,
        weeklyVolumeKm: preRaceKm(weeks, req.runner.level, profile.conversionPace),
      },
      style: req.style,
      strength: req.strength,
      recoveringFrom: { distance: req.race.distance, date: req.race.date },
    },
  };
}

function layoutWeeks(
  req: PlanRequest,
  weekStarts: readonly IsoDate[],
  phase: PhaseName,
  volumes: readonly (WeekVolume | undefined)[],
  { previousSunday, styleOn }: Pick<GenerateOptions, 'previousSunday' | 'styleOn'>,
  layout: (
    laid: (
      options?: { quality?: number; trialS?: number },
      volume?: WeekVolume,
    ) => { frame: WeekFrame; reasons: Reason[] },
    volume: WeekVolume | undefined,
    index: number,
  ) => { frame: WeekFrame; reasons: Reason[] } = (laid) => laid(),
): { frames: WeekFrame[]; reasons: Reason[] } {
  const frames: WeekFrame[] = [];
  const reasons: Reason[] = [];
  weekStarts.forEach((start, i) => {
    const volume = volumes[i];
    const sunday = previousSunday?.(i + 1) ?? frames.at(-1)?.roles.sun;
    const difficulty = styleFor(req, styleOn, i + 1).difficulty;
    const result = layout(
      (options, override) =>
        layoutFrame(req, start, i + 1, phase, override ?? volume, false, sunday, {
          difficulty,
          ...options,
        }),
      volume,
      i + 1,
    );
    frames.push(result.frame);
    reasons.push(...result.reasons);
  });
  return { frames, reasons };
}

function generateRunWalkPlan(req: RunWalkRequest, options: GenerateOptions): Plan {
  const { profile, warnings: profileWarnings } = buildProfile(req);
  const weeks = RUN_WALK_TABLE.length - runWalkStartIndex(req.runner.canRunContinuouslyMinutes);
  const { leadIn, weekStarts } = calendarOf(req.startDate, weeks);
  const { frames, reasons } = layoutWeeks(req, weekStarts, 'runWalk', [], options);
  const built = buildWeeks(req, profile, frames, new Map(), leadIn, options);
  const lastStart = weekStarts.at(-1) as IsoDate;
  return {
    engineVersion: ENGINE_VERSION,
    request: req,
    profile,
    phases: [{ name: 'runWalk', startWeek: 1, endWeek: weeks }],
    weeks: built.weeks,
    warnings: [...profileWarnings, ...reasons, ...built.runReasons, ...built.strengthReasons],
    openEnded: false,
    // A race plan needs a date, so the next step offered here is a base plan
    nextPlan: {
      kind: 'base',
      startDate: addDays(lastStart, 7),
      runner: req.runner,
      fitness: req.fitness,
      style: req.style,
      strength: req.strength,
      base: {
        ceilingKm: LEVEL_LIMITS[req.runner.level].defaultStartKm,
        weeks: RUN_WALK_NEXT_BASE_WEEKS,
      },
    },
  };
}

function generateBasePlan(
  req: BaseRequest,
  horizonWeeks: number | undefined,
  options: GenerateOptions,
): Plan {
  const unitAt = (weekIndex: number) => unitFor(req, options.unitOn, weekIndex);
  const { profile, warnings: profileWarnings } = buildProfile(req);
  const conversionPace = requireConversionPace(profile);
  const weeks = horizonWeeks ?? req.base.weeks ?? BASE_OPEN_ENDED_WEEKS;
  const { leadIn, weekStarts } = calendarOf(req.startDate, weeks);
  // The ceiling caps the start; when the ceiling is below what the week's runs need at the easy
  // floor, the floor raises both the start and the ceiling
  const ceilingBinds = req.base.ceilingKm < startKm(req);
  const stated = statedStartVolume(
    req.runner,
    ceilingBinds ? req.base.ceilingKm : startKm(req),
    conversionPace,
    ceilingBinds ? { km: req.base.ceilingKm, stated: true } : givenKm(req),
  );
  const ceilingS = Math.max(req.base.ceilingKm * conversionPace, stated.startS);
  const curve = volumeCurve({
    phases: weekStarts.map(() => 'base'),
    level: req.runner.level,
    style: req.style,
    injuryHistory: req.runner.injuryHistory,
    startVolumeS: stated.startS,
    ceilingS,
    ...longestRunS(req, conversionPace),
    conversionPace,
    otherRunsCapS: otherRunsCapS(req.runner, 0),
    weekCeilingS: (i) => options.ceilingS?.(i + 1),
    styleAt: (i) => styleFor(req, options.styleOn, i + 1),
  });
  const reasons: Reason[] = [...stated.reasons];
  if (curve.some((w) => w.limitedByRuns)) {
    reasons.push({
      code: 'VOLUME_LIMITED_BY_RUNS',
      params: { runsPerWeek: req.runner.runsPerWeek },
    });
  }

  // Every cutback week holds a 5K time trial. The long run shrinks toward the easy floor to make
  // room, which drops easy runs; only a week too small for the trial plus that floor skips it and
  // stays all easy.
  const floorS = MIN_EASY_RUN_S[req.runner.level];
  const shareCap = LEVEL_LIMITS[req.runner.level].longRunShareCap;
  const timeTrials = new Map<number, Reason>();
  const laid = layoutWeeks(req, weekStarts, 'base', curve, options, (layout, volume, index) => {
    if (!volume?.isCutback) return layout();
    const trialS = trialDurationS(profile, req.startDate, unitAt(index));
    const longFloorS = Math.min(volume.longRunS, floorS);
    if (trialS + longFloorS <= volume.targetS) {
      const longRunS = Math.min(volume.longRunS, Math.max(longFloorS, volume.targetS - trialS));
      const withTrial = layout({ quality: 1, trialS }, { ...volume, longRunS });
      const { frame } = withTrial;
      if (hasQualitySlot(frame)) {
        timeTrials.set(frame.index, { code: 'TIME_TRIAL_RECALIBRATE' });
        // With no easy run left to take up the week, the long run keeps its share beside the trial
        const easyLeft = WEEKDAYS.some((d) => frame.roles[d] === 'easy');
        const shareS = (shareCap / (1 - shareCap)) * trialS;
        if (easyLeft || longRunS <= shareS) return withTrial;
        const capped = { ...volume, longRunS: Math.max(longFloorS, shareS) };
        return { ...withTrial, frame: { ...frame, volume: capped } };
      }
    }
    const easy = layout({ quality: 0 });
    const skipped: Reason = { code: 'TIME_TRIAL_SKIPPED', params: { week: easy.frame.index } };
    return { frame: easy.frame, reasons: [...easy.reasons, skipped] };
  });
  const built = buildWeeks(req, profile, laid.frames, timeTrials, leadIn, {
    ceilingM: (ceilingS / conversionPace) * 1000,
    ...options,
  });
  return {
    engineVersion: ENGINE_VERSION,
    request: req,
    profile,
    phases: [{ name: 'base', startWeek: 1, endWeek: weeks }],
    weeks: built.weeks,
    warnings: [
      ...profileWarnings,
      ...(req.runner.injuryHistory ? [{ code: 'INJURY_GROWTH_REDUCED' } as const] : []),
      ...reasons,
      ...laid.reasons,
      ...built.runReasons,
      ...built.strengthReasons,
    ],
    openEnded: req.base.weeks === undefined,
  };
}

function generateRecoveryPlan(req: RecoveryRequest, options: GenerateOptions): Plan {
  const { profile, warnings: profileWarnings } = buildProfile(req);
  const conversionPace = requireConversionPace(profile);
  const distance = nearestStandard(req.recoveringFrom.distance);
  const weeks = RECOVERY_WEEKS[distance];
  const { leadIn, weekStarts } = calendarOf(req.startDate, weeks);
  // Recovery volume is a share of the weekly volume before the race
  const preRace = givenKm(req);
  const stated = statedStartVolume(req.runner, preRace.km, conversionPace, preRace);
  const curve = volumeCurve({
    phases: weekStarts.map(() => 'recovery'),
    level: req.runner.level,
    style: req.style,
    injuryHistory: req.runner.injuryHistory,
    startVolumeS: stated.startS,
    // With no long run, every run of the week is an easy run
    otherRunsCapS: req.runner.runsPerWeek * MAX_EASY_RUN_S[req.runner.level],
  });
  const limited: Reason[] = curve.some((w) => w.limitedByRuns)
    ? [{ code: 'VOLUME_LIMITED_BY_RUNS', params: { runsPerWeek: req.runner.runsPerWeek } }]
    : [];
  // The rest days after the race hold nothing; the other days of the week keep the daily share
  const volumes = curve.map((volume, i) => {
    const restDays = Object.keys(recoveryRestRoles(req, weekStarts[i] as IsoDate)).length;
    return {
      ...volume,
      targetS: (volume.targetS * (WEEKDAYS.length - restDays)) / WEEKDAYS.length,
    };
  });
  const laid = layoutWeeks(req, weekStarts, 'recovery', volumes, options);
  const built = buildWeeks(req, profile, laid.frames, new Map(), leadIn, options);
  return {
    engineVersion: ENGINE_VERSION,
    request: req,
    profile,
    phases: [{ name: 'recovery', startWeek: 1, endWeek: weeks }],
    weeks: built.weeks,
    warnings: [
      ...profileWarnings,
      ...stated.reasons,
      ...limited,
      ...laid.reasons,
      ...built.runReasons,
      ...built.strengthReasons,
    ],
    openEnded: false,
  };
}

function planOf(
  req: PlanRequest,
  horizonWeeks: number | undefined,
  options: GenerateOptions,
): Plan {
  switch (req.kind) {
    case 'race':
      return generateRacePlan(req, options);
    case 'runWalk':
      return generateRunWalkPlan(req, options);
    case 'base':
      return generateBasePlan(req, horizonWeeks, options);
    case 'recovery':
      return generateRecoveryPlan(req, options);
  }
}

// `horizonWeeks` sets the length of a base plan; extendPlan uses it to add weeks. `options` let a
// regeneration continue from the weeks it keeps.
export function generateWithHorizon(
  request: unknown,
  horizonWeeks?: number,
  options: GenerateOptions = {},
): Plan {
  const req = validateRequest(request);
  if (
    horizonWeeks !== undefined &&
    (req.kind !== 'base' || !(Number.isInteger(horizonWeeks) && horizonWeeks >= 1))
  ) {
    throw new InvalidRequestError(
      'horizonWeeks',
      'only a base plan takes a horizon of whole weeks',
    );
  }
  const plan = planOf(req, horizonWeeks, options);
  if (!options.partial) checkPlan(plan, (w) => unitFor(req, options.unitOn, w.index));
  return plan;
}

export function generatePlan(request: unknown): Plan {
  return generateWithHorizon(request);
}
