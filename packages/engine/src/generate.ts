import { checkPlan } from './checks.js';
import { addDays, daysBetween, WEEKDAYS, weekdayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate, selectTemplate } from './library.js';
import type { Template } from './library.js';
import { nearestStandard, planCalendar, racePhases } from './phases.js';
import { buildProfile } from './profile.js';
import { runWalkSession, runWalkStartIndex, runWalkWeeksNeeded } from './runwalk.js';
import { layoutWeek, qualityCount } from './skeleton.js';
import type { DayRole } from './skeleton.js';
import { buildRunSession, sessionId } from './steps.js';
import type { SessionInput } from './steps.js';
import { placeStrength } from './strength.js';
import {
  ESTIMATED_TIME_TRIAL_WEEKS,
  LEVEL_LIMITS,
  MIN_EASY_RUN_S,
  PRE_RACE_EASY_DAYS_OUT,
  PRE_RACE_REST_DAYS,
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

export interface WeekFrame {
  index: number;
  startDate: IsoDate;
  phase: PhaseName;
  volume?: WeekVolume; // absent in run/walk weeks
  roles: Roles;
  isRaceWeek: boolean;
}

const BUILD_PEAK: readonly PhaseName[] = ['build', 'peak'];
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

function statedStartVolumeS(req: RaceRequest, conversionPace: number): number {
  const limits = LEVEL_LIMITS[req.runner.level];
  const current = req.fitness.weeklyVolumeKm;
  const km =
    current === undefined
      ? limits.defaultStartKm
      : Math.min(START_VOLUME_FACTOR * current, limits.startCapKm);
  return km * conversionPace;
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

export function layoutFrame(
  req: RaceRequest,
  startDate: IsoDate,
  index: number,
  phase: PhaseName,
  volume: WeekVolume | undefined,
  isRaceWeek: boolean,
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
  const layout = layoutWeek({
    availableDays: runner.availableDays,
    runs: Math.min(runner.runsPerWeek, open.length + (hasRace ? 1 : 0)),
    longRunDay,
    quality,
    fixed,
  });
  const frame: WeekFrame = {
    index,
    startDate,
    phase,
    ...(volume ? { volume } : {}),
    roles: layout.roles,
    isRaceWeek,
  };
  return { frame, reasons: layout.reasons };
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

function timeTrialWeek(
  frames: readonly WeekFrame[],
  profile: Profile,
): { index: number; reason: Reason } | undefined {
  if (profile.vdotEstimated) {
    const index = ESTIMATED_TIME_TRIAL_WEEKS.find((n) => hasQualitySlot(frames[n - 1]));
    if (index !== undefined) return { index, reason: { code: 'TIME_TRIAL_ESTIMATED_FITNESS' } };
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
      return { index: frame.index, reason: { code: 'TIME_TRIAL_RECALIBRATE' } };
    }
    if (LOADED.includes(frame.phase) && !cutback) loaded++;
  }
  return undefined;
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
  raceS: number,
): { sessions: RunSession[]; easyS: number } {
  const { volume, roles, startDate, phase } = frame;
  const runDays = WEEKDAYS.filter((d) => roles[d] !== 'rest' && roles[d] !== 'race');

  if (!volume) return { sessions: runWalkSessions(req, profile, frame), easyS: 0 };

  const isCutback = volume.isCutback;
  const progress = progressOf(frames, frame);
  const weekWhy: Reason[] = [
    { code: 'PHASE_PURPOSE', params: { phase } },
    ...(isCutback ? [{ code: 'CUTBACK_WEEK' } as const] : []),
    ...(phase === 'taper' ? [{ code: 'TAPER_WEEK' } as const] : []),
  ];
  const longDay = volume.longRunS > 0 ? runDays.find((d) => roles[d] === 'long') : undefined;
  const qualityDays = runDays.filter((d) => roles[d] === 'quality');
  const easyDays = runDays.filter((d) => d !== longDay && roles[d] !== 'quality');
  const otherRuns = Math.max(1, runDays.length - (longDay ? 1 : 0));
  const sideS = (volume.targetS - (longDay ? volume.longRunS : 0)) / otherRuns;

  const build = (
    template: Template,
    day: Weekday,
    targetS: number,
    extra: Reason[] = [],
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
      template.quality ? sideS : Infinity,
    );
  const select = (role: 'quality' | 'long'): Template => {
    const template = selectTemplate({
      role,
      phase,
      distance: nearestStandard(req.race.distance),
      level: req.runner.level,
      elevation: req.race.elevation,
      planBy: profile.planBy,
      isCutback,
      weekNumber: frame.index,
      history: history[role],
    });
    history[role].push(template.id);
    return template;
  };

  const sessions: RunSession[] = [];
  if (longDay) sessions.push(build(select('long'), longDay, volume.longRunS));
  qualityDays.forEach((day, i) => {
    if (i === 0 && timeTrial?.index === frame.index) {
      sessions.push(build(getTemplate('time-trial-5k'), day, sideS, [timeTrial.reason]));
    } else if (i === 0 && frame.isRaceWeek) {
      sessions.push(build(getTemplate('sharpener'), day, sideS));
    } else {
      sessions.push(build(select('quality'), day, sideS));
    }
  });
  const usedS = sessions.reduce((sum, s) => sum + s.estimatedDurationS, 0) + raceS;
  const easyS = Math.max(
    MIN_EASY_RUN_S[req.runner.level],
    (volume.targetS - usedS) / Math.max(1, easyDays.length),
  );
  for (const day of easyDays) sessions.push(build(getTemplate('easy'), day, easyS));
  return { sessions, easyS };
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
  const { phases, warnings: phaseWarnings } = racePhases(req, runWalkWeeks);
  const weekPhases = weekStarts.map((_, i) => {
    const phase = phases.find((p) => p.startWeek <= i + 1 && i + 1 <= p.endWeek);
    if (!phase) throw new InvalidRequestError('phases', `week ${i + 1} has no phase`);
    return phase.name;
  });

  const runningPhases = weekPhases.filter((p) => p !== 'runWalk');
  const offset = weekPhases.length - runningPhases.length;
  const last = weekStarts.length - 1;
  const layoutReasons: Reason[] = [];
  const frames: WeekFrame[] = [];
  const addFrame = (i: number, volume: WeekVolume | undefined): void => {
    const start = weekStarts[i] as IsoDate;
    const laid = layoutFrame(req, start, i + 1, weekPhases[i] as PhaseName, volume, i === last);
    frames.push(laid.frame);
    layoutReasons.push(...laid.reasons);
  };
  for (let i = 0; i < offset; i++) addFrame(i, undefined);

  // After run/walk weeks, volume picks up where the last run/walk week left off
  const lastRunWalk = frames[offset - 1];
  const startVolumeS = lastRunWalk
    ? runWalkSessions(req, profile, lastRunWalk).reduce((sum, s) => sum + s.estimatedDurationS, 0)
    : statedStartVolumeS(req, conversionPace);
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
  });
  for (let i = offset; i < weekStarts.length; i++) addFrame(i, curve[i - offset]);

  const timeTrial = timeTrialWeek(frames, profile);
  const race = raceSession(req, profile);
  const history: History = { quality: [], long: [] };
  const strengthReasons: Reason[] = [];

  let firstEasyS = MIN_EASY_RUN_S[req.runner.level];

  const weeks = frames.map((frame, i): Week => {
    const raceS = frame.isRaceWeek ? (race.targetTimeS ?? 0) : 0;
    const { sessions: runs, easyS } = runSessions(
      req,
      profile,
      frames,
      frame,
      timeTrial,
      history,
      raceS,
    );
    if (i === 0) firstEasyS = easyS;
    const strength = placeStrength({
      roles: frame.roles,
      // The lead-in before week 1 holds easy runs only, never a long run
      prevWeekLastRole: frames[i - 1]?.roles.sun,
      nextWeekFirstHard: firstHard(frames[i + 1]?.roles),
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
