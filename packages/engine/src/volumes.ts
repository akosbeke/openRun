import { InvalidRequestError } from './errors.js';
import {
  CUTBACK_FACTOR,
  CUTBACK_LONG_FACTOR,
  GROWTH,
  INJURY_GROWTH_REDUCTION,
  LEVEL_LIMITS,
  LOADED_WEEKS_BEFORE_CUTBACK,
  LONG_RUN_PEAK_FACTOR,
  LONG_RUN_SHARE_START,
  LONG_RUN_STEP_MAX_S,
  PEAK_CAP_KM,
  PRE_TAPER_CUTBACK_FACTOR,
  RECOVERY_FACTOR,
  TAPER_FACTORS,
} from './tables.js';
import type { Level, PhaseName, StandardDistance, Style } from './types.js';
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
}

export interface WeekVolume {
  targetS: number;
  longRunS: number;
  isCutback: boolean;
}

const LOADED: readonly PhaseName[] = ['base', 'build', 'peak'];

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
  const growth = Math.min(
    GROWTH[style.volume] - (injuryHistory ? INJURY_GROWTH_REDUCTION : 0),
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

  const loadedCount = phases.filter((p) => LOADED.includes(p)).length;
  const taperLength = phases.filter((p) => p === 'taper').length;

  let lastLoaded: WeekVolume | undefined;
  let consecutiveLoaded = 0;
  let loadedIndex = 0;
  let taperIndex = 0;

  return phases.map((phase, i): WeekVolume => {
    if (phase === 'recovery') {
      return { targetS: RECOVERY_FACTOR * startVolumeS, longRunS: 0, isCutback: false };
    }

    if (phase === 'taper') {
      const factors = TAPER_FACTORS[taperLength];
      const factor = factors?.[taperIndex];
      if (factor === undefined) {
        throw new InvalidRequestError('phases', `unsupported taper length ${taperLength}`);
      }
      const base = lastLoaded ?? { targetS: startVolumeS, longRunS: 0 };
      const isFinal = taperIndex === taperLength - 1;
      taperIndex++;
      return {
        targetS: factor * base.targetS,
        longRunS: isFinal ? 0 : factor * base.longRunS,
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
      lastLoaded ? lastLoaded.targetS * (1 + growth) : startVolumeS,
      volumeCap,
    );
    const longRunShare =
      LONG_RUN_SHARE_START + (limits.longRunShareCap - LONG_RUN_SHARE_START) * share;
    const longRunLimits = [longRunShare * targetS, longRunCap];
    if (lastLoaded) longRunLimits.push(lastLoaded.longRunS + LONG_RUN_STEP_MAX_S);
    else if (input.longestRunS !== undefined) longRunLimits.push(input.longestRunS);
    lastLoaded = { targetS, longRunS: Math.min(...longRunLimits), isCutback: false };
    return lastLoaded;
  });
}
