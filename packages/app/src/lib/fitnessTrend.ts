import { daysBetween, distanceMetres, predictRaceTimeS } from '@openrun/engine';
import type { DistanceUnit, FitnessEntry, IsoDate } from '@openrun/engine';
import type { ChangeContext, Text } from '@openrun/text';
import { distanceName } from './raceStats';

export interface TrendPoint {
  readonly x: number;
  readonly y: number;
}

const PAD_S = 30;

const tenKTime = (e: FitnessEntry): number => predictRaceTimeS(e.vdot, distanceMetres('10k'));

// Plotted range of the estimated 10K in seconds, padded so the line stays off the edges
function timeRange(log: readonly FitnessEntry[]): { fastest: number; slowest: number } {
  const times = log.map(tenKTime);
  const pad = new Set(times).size === 1 ? 2 * PAD_S : PAD_S;
  return { fastest: Math.min(...times) - pad, slowest: Math.max(...times) + pad };
}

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
  const { fastest, slowest } = timeRange(log);
  const span = Math.max(daysBetween(first.date, today), 1);
  return log.map((e) => ({
    x: Math.min((width * daysBetween(first.date, e.date)) / span, width),
    y: (height * (tenKTime(e) - fastest)) / (slowest - fastest),
  }));
}

const TICK_STEPS_S = [60, 120, 300, 600, 1200, 1800];
const MAX_TICKS = 4;

// Gridlines at whole minutes: the smallest of 1, 2, 5, 10, 20 or 30 minutes that gives at most four lines in
// the plotted range, on the same scale as trendPoints
export function trendTicks(
  log: readonly FitnessEntry[],
  height: number,
): { y: number; timeS: number }[] {
  if (log.length === 0) return [];
  const { fastest, slowest } = timeRange(log);
  const at = (step: number): number[] => {
    const times: number[] = [];
    for (let t = Math.ceil(fastest / step) * step; t <= slowest; t += step) times.push(t);
    return times;
  };
  const step = TICK_STEPS_S.find((s) => at(s).length <= MAX_TICKS) ?? 1800;
  return at(step).map((timeS) => ({
    timeS,
    y: (height * (timeS - fastest)) / (slowest - fastest),
  }));
}

export function trendPath(points: readonly TrendPoint[], width: number): string {
  const [first, ...rest] = points;
  if (!first) return '';
  const steps = rest.map((p) => `H${p.x}V${p.y}`).join('');
  return `M${first.x} ${first.y}${steps}H${width}`;
}

export function tenKChange(log: readonly FitnessEntry[], text: Text): string | undefined {
  const first = log[0];
  const last = log[log.length - 1];
  if (!first || !last) return undefined;
  const delta = Math.round(tenKTime(first)) - Math.round(tenKTime(last));
  if (delta === 0) return undefined;
  return `10K ${text.format.raceTime(Math.abs(delta))} ${delta > 0 ? 'faster' : 'slower'} since ${text.format.date(first.date, 'short')}`;
}

export function causeTitle(entry: FitnessEntry, text: Text, context: ChangeContext): string {
  switch (entry.cause.kind) {
    case 'plan':
      return entry.cause.planKind === 'recovery' ? 'Recovery started' : 'Plan started';
    case 'change':
      return text.change(entry.cause.note, context);
    case 'raceResult':
      return 'Race result';
  }
}

const SOURCE_PREFIX = {
  timeTrial: 'Time trial: ',
  tuneUp: 'Race: ',
  training: 'From your training: ',
} as const;

export function basisLine(entry: FitnessEntry, unit: DistanceUnit, text: Text): string {
  const { basis } = entry;
  if (!basis) return 'Estimated from your level';
  const result = `${distanceName(basis.distanceM, unit, text)} in ${text.format.raceTime(basis.timeS)}`;
  return basis.source ? `${SOURCE_PREFIX[basis.source]}${result}` : `${result}, entered by you`;
}

export function trendLabel(log: readonly FitnessEntry[], text: Text): string {
  const steps = log.map(
    (e) => `${text.format.raceTime(tenKTime(e))} on ${text.format.date(e.date, 'short')}`,
  );
  return `Estimated 10K: ${steps.join(', ')}`;
}

export const tenKEstimate = (entry: FitnessEntry, text: Text): string =>
  text.format.raceTime(tenKTime(entry));
