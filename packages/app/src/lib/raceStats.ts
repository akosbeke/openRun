import { distanceMetres, fitnessBasis } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, RaceResult } from '@openrun/engine';
import type { Text } from '@openrun/text';

const DISTANCE_NAMES: ReadonlyArray<readonly [number, string]> = [
  [distanceMetres('5k'), '5K'],
  [distanceMetres('10k'), '10K'],
  [distanceMetres('half'), 'half marathon'],
  [distanceMetres('marathon'), 'marathon'],
];

export const distanceName = (metres: number, unit: DistanceUnit, text: Text): string =>
  DISTANCE_NAMES.find(([m]) => Math.abs(m - metres) < 50)?.[1] ??
  text.format.distance(metres, unit);

function sourceLine(
  plan: Plan,
  result: RaceResult | undefined,
  unit: DistanceUnit,
  text: Text,
  from: 'from' | 'From',
): string {
  if (plan.profile.vdotEstimated || !result) return `${from} your level`;
  const date = text.format.date(result.date, 'short');
  if (result.source === 'timeTrial') return `${from} your time trial, ${date}`;
  if (result.source === 'training') return `${from} your training, ${date}`;
  if (result.source === 'tuneUp') {
    const tuneUp = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'tuneUp' && s.date === result.date);
    const name =
      tuneUp?.kind === 'tuneUp'
        ? text.tuneUpName(tuneUp, unit)
        : distanceName(result.distanceM, unit, text);
    return `${from} your ${name}, ${date}`;
  }
  return `${from} the ${distanceName(result.distanceM, unit, text)} time you entered, ${date}`;
}

// Says where "Fitness today" comes from, and whether a coming time trial will check it. from: how the
// first line starts, in the middle of a sentence or as its own
export function fitnessSourceLines(
  plan: Plan,
  today: IsoDate,
  unit: DistanceUnit,
  text: Text,
  from: 'from' | 'From' = 'from',
): string[] {
  const result = fitnessBasis(plan.request);
  const first = sourceLine(plan, result, unit, text, from);
  if (result?.source) return [first];
  const trial = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.templateId === 'time-trial-5k' && s.date >= today);
  return trial
    ? [first, `Time trial on ${text.format.date(trial.date, 'short')} will check it`]
    : [first];
}
