import { distanceMetres } from '@openrun/engine';
import type {
  Distance,
  DistanceUnit,
  IsoDate,
  PlanRequest,
  RaceResult,
  Weekday,
} from '@openrun/engine';
import type { Text } from '@openrun/text';
import { fromKm } from '../unit';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';
import { stepsFor } from './steps';
import type { AnswerStep } from './steps';

const DISTANCES = {
  '5k': '5K',
  '10k': '10K',
  half: 'half marathon',
  marathon: 'marathon',
} as const;

const RESULT_DISTANCES = new Map(
  (['5k', '10k', 'half', 'marathon'] as const).map((d) => [distanceMetres(d), DISTANCES[d]]),
);

const FOCUS = { running: 'strength for running', overall: 'overall strength' } as const;

const EQUIPMENT = {
  gym: 'gym',
  dumbbells: 'dumbbells at home',
  none: 'no equipment',
} as const;

const days = (list: readonly Weekday[], text: Text) =>
  list.map((d) => text.format.weekday(d, 'short')).join(', ');
const day = (date: IsoDate, text: Text) => text.format.date(date, 'weekdayShort');
const distance = (d: Distance, unit: DistanceUnit, text: Text) =>
  typeof d === 'string' ? DISTANCES[d] : text.format.distance(d.customM, unit);
const typedDistance = (km: number, unit: DistanceUnit, { format }: Text) =>
  format.measure(format.trimmed(fromKm(km, unit), 2), unit);
const sentence = (parts: readonly string[]) => {
  const text = parts.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
};

function result(r: RaceResult, unit: DistanceUnit, text: Text): string {
  const name = RESULT_DISTANCES.get(r.distanceM) ?? text.format.distance(r.distanceM, unit);
  return `${name} in ${text.format.raceTime(r.timeS)} on ${text.format.date(r.date, 'short')}`;
}

function describe(r: PlanRequest, step: AnswerStep, unit: DistanceUnit, text: Text): string {
  const { runner, fitness, strength, style } = r;
  switch (step) {
    case 'race': {
      if (r.kind !== 'race') throw new Error('The race step needs a race plan');
      const { name, date, elevation } = r.race;
      const line = sentence([
        `${distance(r.race.distance, unit, text)} on ${day(date, text)}`,
        `${elevation} course`,
      ]);
      return name === undefined ? line : `${name}: ${line}`;
    }
    case 'base': {
      if (r.kind !== 'base') throw new Error('The base step needs a base plan');
      const { ceilingKm, weeks } = r.base;
      return sentence([
        `base building up to ${typedDistance(ceilingKm, unit, text)} a week`,
        weeks === undefined ? 'open-ended' : `for ${weeks} weeks`,
      ]);
    }
    case 'recovery': {
      if (r.kind !== 'recovery') throw new Error('The recovery step needs a recovery plan');
      const { distance: d, date } = r.recoveringFrom;
      const raced =
        typeof d === 'string' ? DISTANCES[d] : `${text.format.distance(d.customM, unit)} race`;
      return sentence([`recovering from a ${raced} on ${day(date, text)}`]);
    }
    case 'you':
      return sentence([
        `level ${runner.level}`,
        ...(runner.age !== undefined ? [`age ${runner.age}`] : []),
        runner.injuryHistory ? 'injured in the last year' : 'no injuries in the last year',
      ]);
    case 'week': {
      const { runsPerWeek: n, availableDays, longRunDay } = runner;
      const which = availableDays.length > n ? 'from' : 'on';
      return sentence([
        `${n} ${n === 1 ? 'run' : 'runs'} a week ${which} ${days(availableDays, text)}`,
        `long run on ${text.format.weekday(longRunDay, 'short')}`,
      ]);
    }
    case 'fitness':
      return sentence([
        ...(fitness.results.length === 0
          ? ['no recent time']
          : fitness.results.map((x) => result(x, unit, text))),
        ...(fitness.weeklyVolumeKm !== undefined
          ? [`${typedDistance(fitness.weeklyVolumeKm, unit, text)} a week`]
          : []),
        ...(fitness.longestRunKm !== undefined
          ? [`longest run ${typedDistance(fitness.longestRunKm, unit, text)}`]
          : []),
      ]);
    case 'runWalk': {
      const minutes = runner.canRunContinuouslyMinutes ?? 0;
      return sentence([
        'run/walk',
        minutes === 0
          ? 'starting before you can run without stopping'
          : `you can run ${text.format.minutes(minutes)} without stopping`,
      ]);
    }
    case 'start':
      return sentence([`starts ${day(r.startDate, text)}`]);
    case 'strength': {
      if (!strength.enabled) return 'No strength training.';
      const n = strength.sessionsPerWeek;
      return sentence([
        `${n} strength ${n === 1 ? 'session' : 'sessions'} a week on ${days(strength.availableDays, text)}`,
        text.format.minutes(strength.minutes),
        FOCUS[strength.focus],
        EQUIPMENT[strength.equipment],
        strength.legDay === 'withHardRuns' ? 'legs with hard runs' : 'legs on separate days',
      ]);
    }
    case 'style':
      return sentence([`${style.volume} volume`, `${style.difficulty} sessions`]);
  }
}

// One plain sentence per answered step, for the preview's "Built from" list
export function builtFrom(
  d: SetupDraft,
  unit: DistanceUnit,
  text: Text,
): { step: AnswerStep; text: string }[] {
  const request = draftToRequest(d);
  return stepsFor(request.kind)
    .filter((step): step is AnswerStep => step !== 'kind' && step !== 'preview')
    .map((step) => ({ step, text: describe(request, step, unit, text) }));
}
