import { conditionsOn } from './conditions.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate } from './library.js';
import { byDate, countsForPaceCheck, pacedBands, runById } from './log.js';
import { checkedInput, isoDate } from './operations.js';
import { fitnessBasis, goalDistanceM } from './profile.js';
import {
  EFFORT_THRESHOLDS,
  OUTDOOR_REP_TOLERANCE_KPH,
  PACE_DECIDING,
  PACE_STEP_VDOT,
  PACE_WINDOW,
  REP_TOLERANCE_KPH,
  VDOT_RANGE,
} from './tables.js';
import type {
  IsoDate,
  PacedRep,
  PaceCheck,
  PaceSession,
  PaceSuggestion,
  Plan,
  RaceResult,
  RepVerdict,
  RunSession,
  SessionVerdict,
} from './types.js';
import { predictRaceTimeS, vdotFromResult } from './vdot.js';

export function repVerdict(kph: number, band: PacedRep['band'], toleranceKph: number): RepVerdict {
  // Rounded to 0.01 km/h: no float error at the tolerance edge, widens it by under 0.005 km/h
  const outside = (diff: number) => Math.round((diff - toleranceKph) * 100) / 100 > 0;
  if (outside(kph - band.maxKph)) return 'fast';
  if (outside(band.minKph - kph)) return 'slow';
  return 'inBand';
}

export function repTolerance(where: 'treadmill' | 'outdoors', repUnit?: 'mi'): number {
  return where === 'treadmill' ? REP_TOLERANCE_KPH[repUnit ?? 'km'] : OUTDOOR_REP_TOLERANCE_KPH;
}

export function judgeSession(
  reps: readonly { kph: number; band: PacedRep['band'] }[],
  effort: number | undefined,
  role: 'quality' | 'long',
  where: 'treadmill' | 'outdoors',
  repUnit?: 'mi',
): SessionVerdict {
  const tolerance = repTolerance(where, repUnit);
  const verdicts = reps.map((r) => repVerdict(r.kph, r.band, tolerance));
  const slow = verdicts.filter((v) => v === 'slow').length;
  const fast = verdicts.filter((v) => v === 'fast').length;
  const { easy, hard } = EFFORT_THRESHOLDS[role];
  if (slow * 3 >= reps.length || (effort !== undefined && effort >= hard)) return 'struggling';
  if (slow === 0 && (fast * 2 >= reps.length || (effort !== undefined && effort <= easy))) {
    return 'runningFast';
  }
  return 'onTarget';
}

interface Judged {
  readonly session: PaceSession;
  readonly hasReps: boolean;
}

// The records of the day, or the reasons the run was eased by when it was logged: a record
// cleared or undone since then does not make the run count
function conditionsOf(plan: Plan, run: RunSession, date: IsoDate): PaceSession['conditions'] {
  const records = conditionsOn(plan, date);
  const heat = records.heat !== undefined || run.why.some((r) => r.code === 'HOT_DAY');
  const altitude = records.altitude !== undefined || run.why.some((r) => r.code === 'ALTITUDE');
  if (heat && altitude) return 'both';
  if (heat) return 'heat';
  return altitude ? 'altitude' : undefined;
}

function judged(plan: Plan, since: IsoDate): Judged[] {
  return [...(plan.log ?? [])].sort(byDate).flatMap((entry): Judged[] => {
    const run = runById(plan, entry.sessionId);
    if (entry.status !== 'done' || entry.date <= since || !run || !countsForPaceCheck(run)) {
      return [];
    }
    const role = getTemplate(run.templateId).role === 'long' ? 'long' : 'quality';
    const conditions = conditionsOf(plan, run, entry.date);
    const base = {
      sessionId: entry.sessionId,
      date: entry.date,
      nameId: run.nameId,
      kind: role === 'long' ? 'long' : 'speed',
      ...(entry.effort !== undefined && { effort: entry.effort }),
      ...(conditions && { conditions }),
    } as const;
    if (!entry.repKph || !entry.where) {
      return [{ session: base, hasReps: false }];
    }
    const bands = pacedBands(run);
    const kph = entry.repKph;
    const reps = bands.map((band, i) => ({ kph: kph[i] as number, band }));
    const session: PaceSession = {
      ...base,
      reps: { fastestKph: Math.max(...kph), slowestKph: Math.min(...kph), bands },
      verdict: judgeSession(reps, entry.effort, role, entry.where, entry.repUnit),
    };
    return [{ session, hasReps: true }];
  });
}

function suggestion(
  plan: Plan,
  direction: 'up' | 'down',
  fromVdot: number,
  today: IsoDate,
  sessionIds: readonly string[],
): PaceSuggestion | undefined {
  const step = direction === 'up' ? PACE_STEP_VDOT : -PACE_STEP_VDOT;
  const target = Math.min(VDOT_RANGE.max, Math.max(VDOT_RANGE.min, fromVdot + step));
  const distanceM = goalDistanceM(plan.request);
  let timeS = Math.round(predictRaceTimeS(target, distanceM));
  // Rounding to whole seconds can step just outside the range a result must stay in
  if (vdotFromResult(distanceM, timeS) < VDOT_RANGE.min) timeS -= 1;
  if (vdotFromResult(distanceM, timeS) > VDOT_RANGE.max) timeS += 1;
  const toVdot = vdotFromResult(distanceM, timeS);
  if (direction === 'up' ? toVdot <= fromVdot : toVdot >= fromVdot) return undefined;
  const result: RaceResult = { distanceM, timeS, date: today, source: 'training' };
  return { direction, fromVdot, toVdot, result, sessionIds };
}

export function paceCheck(plan: Plan, today: IsoDate): PaceCheck | undefined {
  checkedInput(plan);
  const day = isoDate(today, 'today');
  const fromVdot = plan.profile.vdot;
  if (plan.request.kind === 'runWalk' || fromVdot === undefined) return undefined;
  const sinceDate = fitnessBasis(plan.request)?.date ?? plan.request.startDate;
  const all = judged(plan, sinceDate);
  const sessions = all.map((j) => j.session);
  // Heat and altitude slow a run for reasons other than fitness
  const window = all
    .filter((j) => j.hasReps && j.session.conditions === undefined)
    .slice(-PACE_WINDOW)
    .map((j) => j.session);
  const withVerdict = (v: SessionVerdict) => window.filter((s) => s.verdict === v);
  const struggling = withVerdict('struggling');
  const fast = withVerdict('runningFast');
  const status: PaceCheck['status'] =
    window.length === 0
      ? 'noData'
      : struggling.length >= PACE_DECIDING
        ? 'struggling'
        : fast.length >= PACE_DECIDING
          ? 'runningFast'
          : 'onTarget';
  const ids = (list: readonly PaceSession[]) => list.map((s) => s.sessionId);
  const proposed =
    status === 'struggling'
      ? suggestion(plan, 'down', fromVdot, day, ids(struggling))
      : status === 'runningFast' && struggling.length === 0
        ? suggestion(plan, 'up', fromVdot, day, ids(fast))
        : undefined;
  const { paceDismissed } = plan;
  const dismissed =
    paceDismissed !== undefined &&
    window.at(-1)?.sessionId === paceDismissed.sessionId &&
    paceDismissed.direction === proposed?.direction;
  return {
    status,
    sinceDate,
    sessions,
    ...(proposed && !dismissed && { suggestion: proposed }),
  };
}

export function dismissPaceSuggestion(plan: Plan, today: IsoDate): Plan {
  const check = paceCheck(plan, today);
  if (!check?.suggestion) {
    throw new InvalidRequestError('plan', 'has no pace suggestion to dismiss', {
      code: 'no-suggestion',
    });
  }
  const newest = check.sessions
    .filter((s) => s.verdict !== undefined && s.conditions === undefined)
    .at(-1) as PaceSession;
  return {
    ...plan,
    paceDismissed: { sessionId: newest.sessionId, direction: check.suggestion.direction },
  };
}
