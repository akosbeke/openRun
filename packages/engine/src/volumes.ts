import { InvalidRequestError, PlanInvariantError } from './errors.js';
import {
  BASE_FROM_PLAN,
  CUTBACK_FACTOR,
  CUTBACK_LONG_FACTOR,
  GROWTH,
  INJURY_GROWTH_REDUCTION,
  LEVEL_LIMITS,
  LOADED_PHASES,
  LOADED_WEEKS_BEFORE_CUTBACK,
  LONG_RUN_PEAK_FACTOR,
  LONG_RUN_SHARE_START,
  LONG_RUN_STEP_MAX_S,
  PEAK_CAP_KM,
  PRE_TAPER_CUTBACK_FACTOR,
  RECOVERY_FACTOR,
  TAPER_FACTORS,
} from './tables.js';
import type { Level, PhaseName, StandardDistance, Style, Week } from './types.js';
import { distanceMetres } from './vdot.js';

export interface VolumeInput {
  phases: PhaseName[]; // one per week
  distance?: StandardDistance;
  level: Level;
  style: Style;
  injuryHistory: boolean;
  startVolumeS: number;
  ceilingS?: number;
  longestRunS?: number;
  conversionPace?: number; // seconds per km, converts km caps to time
  otherRunsCapS?: number; // most the runs besides the long run can hold in a week
  weekCeilingS?: (week: number) => number | undefined; // caps a loaded week, by position
  styleAt?: (week: number) => Style; // the style in effect for a week, by position; default `style`
}

export interface WeekVolume {
  targetS: number;
  longRunS: number;
  isCutback: boolean;
  limitedByRuns?: true; // the run count, not growth or the peak cap, set this week's volume
}

export function volumeCurve(input: VolumeInput): WeekVolume[] {
  const { phases, distance, level, style, injuryHistory, startVolumeS, conversionPace } = input;
  if (phases.some((p) => p === 'leadIn' || p === 'runWalk')) {
    throw new InvalidRequestError(
      'phases',
      'volumeCurve handles only base, build, peak, taper and recovery weeks',
    );
  }
  if (!(startVolumeS > 0)) {
    throw new InvalidRequestError('startVolumeS', 'start volume must be positive');
  }

  const limits = LEVEL_LIMITS[level];
  const growthAt = (i: number): number =>
    Math.min(
      GROWTH[(input.styleAt?.(i) ?? style).volume] - (injuryHistory ? INJURY_GROWTH_REDUCTION : 0),
      limits.maxGrowth,
    );
  const volumeCaps = [input.ceilingS];
  const longRunCaps = [limits.longRunCapMin * 60];
  if (distance !== undefined && conversionPace !== undefined) {
    volumeCaps.push(PEAK_CAP_KM[distance][level] * conversionPace);
    longRunCaps.push(
      LONG_RUN_PEAK_FACTOR[distance] * (distanceMetres(distance) / 1000) * conversionPace,
    );
  }
  const volumeCap = Math.min(...volumeCaps.filter((c) => c !== undefined));
  const longRunCap = Math.min(...longRunCaps);

  const loadedCount = phases.filter((p) => LOADED_PHASES.includes(p)).length;
  const taperLength = phases.filter((p) => p === 'taper').length;

  let lastLoaded: WeekVolume | undefined;
  let consecutiveLoaded = 0;
  let loadedIndex = 0;
  let taperIndex = 0;

  return phases.map((phase, i): WeekVolume => {
    if (phase === 'recovery') {
      // No long run: the whole week is the other runs
      const targetS = RECOVERY_FACTOR * startVolumeS;
      const cap = input.otherRunsCapS;
      return cap !== undefined && targetS > cap
        ? { targetS: cap, longRunS: 0, isCutback: false, limitedByRuns: true }
        : { targetS, longRunS: 0, isCutback: false };
    }

    if (phase === 'taper') {
      const factors = TAPER_FACTORS[taperLength];
      const factor = factors?.[taperIndex];
      if (factor === undefined) {
        throw new InvalidRequestError('phases', `unsupported taper length ${taperLength}`);
      }
      if (!lastLoaded) {
        throw new InvalidRequestError('phases', 'a taper needs a loaded week before it');
      }
      // The final taper week has no long run
      const isFinal = taperIndex === taperLength - 1;
      taperIndex++;
      return {
        targetS: factor * lastLoaded.targetS,
        longRunS: isFinal ? 0 : factor * lastLoaded.longRunS,
        isCutback: false,
      };
    }

    const share = loadedCount > 1 ? loadedIndex / (loadedCount - 1) : 0;
    loadedIndex++;

    if (lastLoaded && consecutiveLoaded === LOADED_WEEKS_BEFORE_CUTBACK) {
      consecutiveLoaded = 0;
      const factor = phases[i + 1] === 'taper' ? PRE_TAPER_CUTBACK_FACTOR : CUTBACK_FACTOR;
      return {
        targetS: factor * lastLoaded.targetS,
        longRunS: CUTBACK_LONG_FACTOR * lastLoaded.longRunS,
        isCutback: true,
      };
    }

    consecutiveLoaded++;
    const targetS = Math.min(
      lastLoaded ? lastLoaded.targetS * (1 + growthAt(i)) : startVolumeS,
      volumeCap,
      input.weekCeilingS?.(i) ?? Infinity,
    );
    const longRunShare =
      LONG_RUN_SHARE_START + (limits.longRunShareCap - LONG_RUN_SHARE_START) * share;
    const longRunLimits = [longRunCap];
    if (lastLoaded) longRunLimits.push(lastLoaded.longRunS + LONG_RUN_STEP_MAX_S);
    else if (input.longestRunS !== undefined) longRunLimits.push(input.longestRunS);
    const longCapS = Math.min(...longRunLimits);
    const longRunS = Math.min(longRunShare * targetS, longCapS);
    const otherCap = input.otherRunsCapS;
    if (otherCap !== undefined && targetS - longRunS > otherCap) {
      // Largest week whose runs besides the long run fit the cap, the long run keeping its share
      const byShare = otherCap / (1 - longRunShare);
      const capped =
        longRunShare * byShare <= longCapS
          ? { targetS: byShare, longRunS: longRunShare * byShare }
          : { targetS: longCapS + otherCap, longRunS: longCapS };
      lastLoaded = { ...capped, isCutback: false, limitedByRuns: true };
    } else {
      lastLoaded = { targetS, longRunS, isCutback: false };
    }
    return lastLoaded;
  });
}

function weekKm(week: Week, conversionPace: number | undefined): number {
  if (week.plannedDistanceM !== undefined) return week.plannedDistanceM / 1000;
  if (conversionPace === undefined) {
    throw new PlanInvariantError('weekVolume', week.index, 'no distance and no conversion pace');
  }
  return week.plannedDurationS / conversionPace;
}

// The weekly volume the weeks built up to, before tapering or racing
export function preRaceKm(
  weeks: readonly Week[],
  level: Level,
  conversionPace: number | undefined,
): number {
  const loaded = weeks.filter(
    (w) =>
      !BASE_FROM_PLAN.skippedPhases.includes(w.phase) &&
      !w.isCutback &&
      !w.sessions.some((s) => s.kind === 'race'),
  );
  const last = loaded.at(-1);
  const floor = LEVEL_LIMITS[level].defaultStartKm;
  if (!last) return floor;
  const peak = Math.max(...weeks.map((w) => weekKm(w, conversionPace)));
  return Math.max(Math.round(Math.min(weekKm(last, conversionPace), peak)), floor);
}
