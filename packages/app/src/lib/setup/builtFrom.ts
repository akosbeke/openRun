import { distanceMetres } from '@openrun/engine';
import type {
  Distance,
  DistanceUnit,
  IsoDate,
  PlanRequest,
  RaceResult,
  Weekday,
} from '@openrun/engine';
import { formatDate, formatDistance, formatRaceTime } from '../format';
import { fromKm } from '../unit';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';
import { stepsFor } from './steps';
import type { AnswerStep } from './steps';

const DAYS: Record<Weekday, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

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

const days = (list: readonly Weekday[]) => list.map((d) => DAYS[d]).join(', ');
const day = (date: IsoDate) => `${formatDate(date, 'weekday')} ${formatDate(date, 'short')}`;
const distance = (d: Distance, unit: DistanceUnit) =>
  typeof d === 'string' ? DISTANCES[d] : formatDistance(d.customM, unit);
const typedDistance = (km: number, unit: DistanceUnit) => `${fromKm(km, unit)} ${unit}`;
const sentence = (parts: readonly string[]) => {
  const text = parts.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
};

function result(r: RaceResult, unit: DistanceUnit): string {
  const name = RESULT_DISTANCES.get(r.distanceM) ?? formatDistance(r.distanceM, unit);
  return `${name} in ${formatRaceTime(r.timeS)} on ${formatDate(r.date, 'short')}`;
}

function describe(r: PlanRequest, step: AnswerStep, unit: DistanceUnit): string {
  const { runner, fitness, strength, style } = r;
  switch (step) {
    case 'race': {
      if (r.kind !== 'race') throw new Error('The race step needs a race plan');
      const { name, date, elevation } = r.race;
      const text = sentence([
        `${distance(r.race.distance, unit)} on ${day(date)}`,
        `${elevation} course`,
      ]);
      return name === undefined ? text : `${name}: ${text}`;
    }
    case 'base': {
      if (r.kind !== 'base') throw new Error('The base step needs a base plan');
      const { ceilingKm, weeks } = r.base;
      return sentence([
        `base building up to ${typedDistance(ceilingKm, unit)} a week`,
        weeks === undefined ? 'open-ended' : `for ${weeks} weeks`,
      ]);
    }
    case 'recovery': {
      if (r.kind !== 'recovery') throw new Error('The recovery step needs a recovery plan');
      const { distance: d, date } = r.recoveringFrom;
      const raced =
        typeof d === 'string' ? DISTANCES[d] : `${formatDistance(d.customM, unit)} race`;
      return sentence([`recovering from a ${raced} on ${day(date)}`]);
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
        `${n} ${n === 1 ? 'run' : 'runs'} a week ${which} ${days(availableDays)}`,
        `long run on ${DAYS[longRunDay]}`,
      ]);
    }
    case 'fitness':
      return sentence([
        ...(fitness.results.length === 0
          ? ['no recent time']
          : fitness.results.map((x) => result(x, unit))),
        ...(fitness.weeklyVolumeKm !== undefined
          ? [`${typedDistance(fitness.weeklyVolumeKm, unit)} a week`]
          : []),
        ...(fitness.longestRunKm !== undefined
          ? [`longest run ${typedDistance(fitness.longestRunKm, unit)}`]
          : []),
      ]);
    case 'runWalk': {
      const minutes = runner.canRunContinuouslyMinutes ?? 0;
      return sentence([
        'run/walk',
        minutes === 0
          ? 'starting before you can run without stopping'
          : `you can run ${minutes} min without stopping`,
      ]);
    }
    case 'start':
      return sentence([`starts ${day(r.startDate)}`]);
    case 'strength': {
      if (!strength.enabled) return 'No strength training.';
      const n = strength.sessionsPerWeek;
      return sentence([
        `${n} strength ${n === 1 ? 'session' : 'sessions'} a week on ${days(strength.availableDays)}`,
        `${strength.minutes} min`,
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
export function builtFrom(d: SetupDraft, unit: DistanceUnit): { step: AnswerStep; text: string }[] {
  const request = draftToRequest(d);
  return stepsFor(request.kind)
    .filter((step): step is AnswerStep => step !== 'kind' && step !== 'preview')
    .map((step) => ({ step, text: describe(request, step, unit) }));
}
