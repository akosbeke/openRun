import { distanceMetres, fitnessBasis } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, RaceResult } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { formatDate, formatDistance } from './format';

const DISTANCE_NAMES: ReadonlyArray<readonly [number, string]> = [
  [distanceMetres('5k'), '5K'],
  [distanceMetres('10k'), '10K'],
  [distanceMetres('half'), 'half marathon'],
  [distanceMetres('marathon'), 'marathon'],
];

export const distanceName = (metres: number, unit: DistanceUnit): string =>
  DISTANCE_NAMES.find(([m]) => Math.abs(m - metres) < 50)?.[1] ?? formatDistance(metres, unit);

function sourceLine(
  plan: Plan,
  result: RaceResult | undefined,
  unit: DistanceUnit,
  text: Text,
): string {
  if (plan.profile.vdotEstimated || !result) return 'from your level';
  const date = formatDate(result.date, 'short');
  if (result.source === 'timeTrial') return `from your time trial, ${date}`;
  if (result.source === 'training') return `from your training, ${date}`;
  if (result.source === 'tuneUp') {
    const tuneUp = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'tuneUp' && s.date === result.date);
    const name =
      tuneUp?.kind === 'tuneUp'
        ? text.tuneUpName(tuneUp, unit)
        : distanceName(result.distanceM, unit);
    return `from your ${name}, ${date}`;
  }
  return `from the ${distanceName(result.distanceM, unit)} time you entered, ${date}`;
}

// Says where "Fitness today" comes from, and whether a coming time trial will check it
export function fitnessSourceLines(
  plan: Plan,
  today: IsoDate,
  unit: DistanceUnit,
  text: Text,
): string[] {
  const result = fitnessBasis(plan.request);
  const first = sourceLine(plan, result, unit, text);
  if (result?.source) return [first];
  const trial = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.templateId === 'time-trial-5k' && s.date >= today);
  return trial
    ? [first, `Time trial on ${formatDate(trial.date, 'short')} will check it`]
    : [first];
}
