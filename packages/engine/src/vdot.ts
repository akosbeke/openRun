import { InvalidRequestError } from './errors.js';
import { PACE_FRACTIONS } from './tables.js';
import type { Distance, PaceZones, StandardDistance } from './types.js';

const STANDARD_DISTANCE_M: Record<StandardDistance, number> = {
  '5k': 5000,
  '10k': 10000,
  half: 21097.5,
  marathon: 42195,
};

const MIN_RACE_MIN = 1;
const MAX_RACE_MIN = 600;
const VDOT_TOLERANCE = 0.001;

export function distanceMetres(d: Distance): number {
  return typeof d === 'string' ? STANDARD_DISTANCE_M[d] : d.customM;
}

export function vdotFromResult(distanceM: number, timeS: number): number {
  if (!(distanceM > 0) || !Number.isFinite(distanceM)) {
    throw new InvalidRequestError('distanceM', `Distance must be positive, got ${distanceM}`);
  }
  if (!(timeS > 0) || !Number.isFinite(timeS)) {
    throw new InvalidRequestError('timeS', `Time must be positive, got ${timeS}`);
  }
  const minutes = timeS / 60;
  const velocity = distanceM / minutes;
  const vo2 = -4.6 + 0.182258 * velocity + 0.000104 * velocity ** 2;
  const fractionOfMax =
    0.8 + 0.1894393 * Math.exp(-0.012778 * minutes) + 0.2989558 * Math.exp(-0.1932605 * minutes);
  return vo2 / fractionOfMax;
}

function assertVdot(vdot: number): void {
  if (!(vdot > 0) || !Number.isFinite(vdot)) {
    throw new InvalidRequestError('vdot', `VDOT must be positive and finite, got ${vdot}`);
  }
}

export function predictRaceTimeS(vdot: number, distanceM: number): number {
  assertVdot(vdot);
  let slowMin = MAX_RACE_MIN;
  let fastMin = MIN_RACE_MIN;
  // VDOT falls as time grows, so the target must lie between the two ends.
  if (
    vdotFromResult(distanceM, slowMin * 60) > vdot ||
    vdotFromResult(distanceM, fastMin * 60) < vdot
  ) {
    throw new InvalidRequestError('vdot', `VDOT ${vdot} gives no race time for ${distanceM} m`);
  }
  for (;;) {
    const midMin = (slowMin + fastMin) / 2;
    const diff = vdotFromResult(distanceM, midMin * 60) - vdot;
    if (Math.abs(diff) <= VDOT_TOLERANCE) return midMin * 60;
    if (diff > 0) fastMin = midMin;
    else slowMin = midMin;
  }
}

export function paceAtFraction(vdot: number, fraction: number): number {
  assertVdot(vdot);
  const a = 0.000104;
  const b = 0.182258;
  const c = -(4.6 + fraction * vdot);
  const velocity = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return 60000 / velocity;
}

export function paceZones(vdot: number): PaceZones {
  const marathonM = STANDARD_DISTANCE_M.marathon;
  return {
    easyCeiling: paceAtFraction(vdot, PACE_FRACTIONS.easyCeiling),
    marathon: predictRaceTimeS(vdot, marathonM) / (marathonM / 1000),
    threshold: paceAtFraction(vdot, PACE_FRACTIONS.threshold),
    interval: paceAtFraction(vdot, PACE_FRACTIONS.interval),
    repetition: paceAtFraction(vdot, PACE_FRACTIONS.repetition),
  };
}
