import type {
  DistanceUnit,
  FitnessCause,
  IsoDate,
  PaceCheck,
  PacedRep,
  PaceSession,
  RaceResult,
} from '@openrun/engine';
import type { FitnessSource } from '../../codes.js';
import type { Format } from '../../format.js';
import { raceNear } from '../../namedDistances.js';
import type { ChangeContext, ChangeText } from '../changes.js';
import { DISTANCES_IN_SENTENCE } from '../distances.js';
import { distanceNames } from '../names.js';

const STATUSES: Record<Exclude<PaceCheck['status'], 'noData'>, string> = {
  onTarget: 'On target',
  runningFast: 'Running fast',
  struggling: 'Struggling',
};

const SESSION_KINDS: Record<PaceSession['kind'], string> = { speed: 'Speed', long: 'Long' };

const NOT_COUNTED: Record<NonNullable<PaceSession['conditions']>, string> = {
  heat: 'Hot day: not counted',
  altitude: 'At altitude: not counted',
  both: 'Heat and altitude: not counted',
};

type PacedSession = Pick<PaceSession, 'date' | 'effort'> & {
  readonly fastestKph: number;
  readonly slowestKph: number;
};

// The page of the estimated race times, and where today's fitness comes from
export function fitnessText(f: Format, change: ChangeText) {
  const { tuneUpName } = distanceNames(f);
  const day = (date: IsoDate) => f.date(date, 'short');
  const distance = (metres: number, unit: DistanceUnit): string => {
    const race = raceNear(metres);
    return race ? DISTANCES_IN_SENTENCE[race] : f.distance(metres, unit);
  };

  return {
    ifRacedToday: 'If you raced today',
    note: "These times come from the fitness behind your plan's paces. Effort and weather on the day still decide the real time.",
    estimated: 'Estimated 10K',
    fasterIsHigher: 'Faster is higher',
    whatChanged: 'What changed it',
    rebuilt: "Your earlier fitness history couldn't be read, so it was rebuilt from your plans.",
    none: 'Your fitness shows here once you have a plan with paces.',

    // use: on a line of its own, or going on from "Fitness today"
    source: (source: FitnessSource, use: 'ownLine' | 'inSentence', unit: DistanceUnit): string => {
      const from = use === 'ownLine' ? 'From' : 'from';
      switch (source.from) {
        case 'level':
          return `${from} your level`;
        case 'timeTrial':
          return `${from} your time trial, ${day(source.date)}`;
        case 'training':
          return `${from} your training, ${day(source.date)}`;
        case 'tuneUp': {
          const { race, inPlan } = source;
          const name = inPlan ? tuneUpName(race, unit) : distance(race.distanceM, unit);
          return `${from} your ${name}, ${day(race.date)}`;
        }
        case 'entered': {
          const { distanceM, date } = source.race;
          return `${from} the ${distance(distanceM, unit)} time you entered, ${day(date)}`;
        }
      }
    },
    timeTrialCheck: (date: IsoDate) => `Time trial on ${day(date)} will check it`,

    // fasterS: below zero when slower
    tenKChange: (fasterS: number, since: IsoDate): string =>
      fasterS > 0
        ? `10K ${f.raceTime(fasterS)} faster since ${day(since)}`
        : `10K ${f.raceTime(-fasterS)} slower since ${day(since)}`,
    // For screen readers: the chart
    trend: (steps: readonly { readonly timeS: number; readonly date: IsoDate }[]) =>
      `Estimated 10K: ${steps.map((s) => `${f.raceTime(s.timeS)} on ${day(s.date)}`).join(', ')}`,

    // What changed the fitness
    cause: (cause: FitnessCause, context: ChangeContext): string => {
      switch (cause.kind) {
        case 'plan':
          return cause.planKind === 'recovery' ? 'Recovery started' : 'Plan started';
        case 'change':
          return change(cause.note, context);
        case 'raceResult':
          return 'Race result';
      }
    },
    // The result it was estimated from
    basis: (basis: RaceResult | undefined, unit: DistanceUnit): string => {
      if (!basis) return 'Estimated from your level';
      const { distanceM, timeS, source } = basis;
      const result = `${distance(distanceM, unit)} in ${f.raceTime(timeS)}`;
      if (source === undefined) return `${result}, entered by you`;
      switch (source) {
        case 'timeTrial':
          return `Time trial: ${result}`;
        case 'tuneUp':
          return `Race: ${result}`;
        case 'training':
          return `From your training: ${result}`;
      }
    },
  };
}

// The page that checks the runs against the paces of the plan
export function paceCheckText(f: Format) {
  const day = (date: IsoDate) => f.date(date, 'short');
  const effortText = (effort: number) => `effort ${effort}`;

  return {
    title: 'Pace check',
    byEffort: 'This plan sets paces by effort, so it has no pace check.',
    status: STATUSES,
    noData: (since: IsoDate) => `No paced runs since ${day(since)}`,
    since: (date: IsoDate) => `Since ${day(date)}`,
    sessions: 'Sessions',
    kind: SESSION_KINDS,
    noneLogged: 'None logged yet.',
    legend: 'Shaded: target band. Higher is faster.',
    notCounted: (date: IsoDate, conditions: NonNullable<PaceSession['conditions']>) =>
      `${day(date)} · ${NOT_COUNTED[conditions]}`,
    noPaces: (date: IsoDate) => `${day(date)} · no rep paces recorded`,

    chart: 'Rep speeds against the target band',
    effort: effortText,
    // For screen readers: a session in the chart, with the speeds of its reps
    session: (
      { date, effort, fastestKph, slowestKph }: PacedSession,
      { minKph, maxKph }: PacedRep['band'],
      unit: DistanceUnit,
    ): string => {
      const range = (from: number, to: number) => {
        const speeds = [...new Set([from, to])].map((kph) => f.speedNumber(kph, unit));
        return f.measure(speeds.join('–'), f.speedUnit(unit));
      };
      const rated = effort === undefined ? 'no effort' : effortText(effort);
      return `${day(date)}, ${rated}: ${range(slowestKph, fastestKph)} against ${range(minKph, maxKph)}`;
    },
  };
}
