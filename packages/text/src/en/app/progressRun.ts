import { metresPer } from '@openrun/engine';
import type {
  DistanceUnit,
  PlannedRep,
  RepVerdict,
  RunNameId,
  RunRecord,
  Split,
} from '@openrun/engine';
import type { Format } from '../../format.js';
import { RUN_GONE } from '../problems.js';
import { runName } from '../runNames.js';
import type { PlanText } from './plan.js';

const VERDICTS: Record<RepVerdict, string> = {
  inBand: 'in range',
  fast: 'fast',
  slow: 'slow',
};

const SPLIT_UNITS: Record<DistanceUnit, string> = { km: 'Km', mi: 'Mile' };

// The page of a run
export function progressRunText(f: Format, { details, session: { figure, page } }: PlanText) {
  return {
    location: { outdoor: page.where.outdoor, indoor: 'Indoor' } satisfies Record<
      RunRecord['location'],
      string
    >,
    figure: {
      distance: figure.distance,
      time: figure.time,
      averagePace: 'Avg pace',
      averageHr: 'Avg HR',
      effort: figure.effort,
      climb: 'Climb',
      descent: 'Descent',
    },
    effort: (effort: number) => f.measureParts(String(effort), '/10'),
    planned: 'Planned',
    trackUnreadable: "This run's details couldn't be read.",
    source: 'Source',
    missing: RUN_GONE,

    // The reps of a planned run
    reps: {
      heading: 'Plan vs actual',
      column: { rep: 'Rep', pace: figure.pace, target: 'Target', result: 'Result' },
      // As paces, the fastest first
      target: ({ minKph, maxKph }: PlannedRep['band'], unit: DistanceUnit) =>
        `${f.pace(3600 / maxKph, unit)}–${f.pace(3600 / minKph, unit)}`,
      verdict: VERDICTS,
    },

    splits: {
      heading: 'Splits',
      unit: SPLIT_UNITS,
      pace: figure.pace,
      hr: 'HR',
      // A split that shows as 1.00 has its number, like every full km or mile
      name: ({ index, distanceM }: Pick<Split, 'index' | 'distanceM'>, unit: DistanceUnit) => {
        const length = Number((distanceM / metresPer(unit)).toFixed(2));
        return length === 1 ? String(index) : f.decimal(length, 2);
      },
      // The change in pace, so a faster split is −
      change: (deltaS: number | undefined, unit: DistanceUnit): string => {
        if (deltaS === undefined) return '';
        const sign = deltaS > 0 ? '−' : deltaS < 0 ? '+' : '±';
        return `${sign}${f.pace(Math.abs(deltaS), unit)}`;
      },
    },

    bestEfforts: {
      heading: 'Best efforts',
      record: 'Your record',
      indoorNote: "The distance comes from your watch, so these don't count as records.",
    },

    heartRate: {
      heading: figure.heartRate,
      average: 'Avg',
      max: 'Max',
      // For screen readers. over: what the line runs along
      chart: (over: 'distance' | 'time', average: number, max: number): string =>
        over === 'distance'
          ? `Heart rate over distance, average ${f.heartRate(average)}, max ${f.heartRate(max)}`
          : `Heart rate over time, average ${f.heartRate(average)}, max ${f.heartRate(max)}`,
    },

    zones: {
      heading: details.hrZones,
      // Beside the time in it; screen readers get the full name
      short: (zone: number) => `Z${zone}`,
      name: details.hrZone,
      share: (percent: number) => `${percent}%`,
      edit: 'Edit zones',
      setUp: 'Set your max heart rate',
    },

    link: 'Link to a planned run',
    unlink: {
      from: (planned: RunNameId) => `Unlink from ${runName(planned)}`,
      title: 'Unlink this run?',
      // ownLog: the runner made the log, so it stays
      body: (planned: RunNameId, ownLog: boolean): string =>
        ownLog
          ? `${runName(planned)} stays done, with the log you made. The run stays in Activity.`
          : `${runName(planned)} will be open again. The run stays in Activity.`,
      confirm: 'Unlink',
    },

    delete: {
      open: 'Delete run',
      title: 'Delete this run?',
      // linked: to a session of the plan
      body: (linked: boolean): string =>
        linked
          ? 'Its track and heart rate are removed. The session stays done.'
          : 'Its track and heart rate are removed.',
      confirm: 'Delete',
    },
  };
}
