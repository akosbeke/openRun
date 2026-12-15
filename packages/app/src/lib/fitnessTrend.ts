import { daysBetween, distanceMetres, predictRaceTimeS } from '@openrun/engine';
import type { FitnessEntry, IsoDate } from '@openrun/engine';
import { formatDate, formatRaceTime } from './format';
import { distanceName } from './raceStats';

export interface TrendPoint {
  readonly x: number;
  readonly y: number;
}

const PAD_S = 30;

const tenKTime = (e: FitnessEntry): number => predictRaceTimeS(e.vdot, distanceMetres('10k'));

// Step line of the estimated 10K, faster higher; x runs from the first entry to today, and an entry
// after today (a plan that starts later) sits at the right edge
export function trendPoints(
  log: readonly FitnessEntry[],
  today: IsoDate,
  width: number,
  height: number,
): TrendPoint[] {
  const first = log[0];
  if (!first) return [];
  const times = log.map(tenKTime);
  const pad = new Set(times).size === 1 ? 2 * PAD_S : PAD_S;
  const fastest = Math.min(...times) - pad;
  const slowest = Math.max(...times) + pad;
  const span = Math.max(daysBetween(first.date, today), 1);
  return log.map((e) => ({
    x: Math.min((width * daysBetween(first.date, e.date)) / span, width),
    y: (height * (tenKTime(e) - fastest)) / (slowest - fastest),
  }));
}

export function trendPath(points: readonly TrendPoint[], width: number): string {
  const [first, ...rest] = points;
  if (!first) return '';
  const steps = rest.map((p) => `H${p.x}V${p.y}`).join('');
  return `M${first.x} ${first.y}${steps}H${width}`;
}

export function tenKChange(log: readonly FitnessEntry[]): string | undefined {
  const first = log[0];
  const last = log[log.length - 1];
  if (!first || !last) return undefined;
  const delta = Math.round(tenKTime(first)) - Math.round(tenKTime(last));
  if (delta === 0) return undefined;
  return `10K ${formatRaceTime(Math.abs(delta))} ${delta > 0 ? 'faster' : 'slower'} since ${formatDate(first.date, 'short')}`;
}

export function causeTitle(entry: FitnessEntry): string {
  switch (entry.cause.kind) {
    case 'plan':
      return entry.cause.planKind === 'recovery' ? 'Recovery started' : 'Plan started';
    case 'change':
      return entry.cause.label;
    case 'raceResult':
      return 'Race result';
  }
}

const SOURCE_PREFIX = {
  timeTrial: 'Time trial: ',
  tuneUp: 'Race: ',
  training: 'From your training: ',
} as const;

export function basisLine(entry: FitnessEntry): string {
  const { basis } = entry;
  if (!basis) return 'Estimated from your level';
  const result = `${distanceName(basis.distanceM)} in ${formatRaceTime(basis.timeS)}`;
  return basis.source ? `${SOURCE_PREFIX[basis.source]}${result}` : `${result}, entered by you`;
}

export function trendLabel(log: readonly FitnessEntry[]): string {
  const steps = log.map((e) => `${formatRaceTime(tenKTime(e))} on ${formatDate(e.date, 'short')}`);
  return `Estimated 10K: ${steps.join(', ')}`;
}

export const tenKEstimate = (entry: FitnessEntry): string => formatRaceTime(tenKTime(entry));
