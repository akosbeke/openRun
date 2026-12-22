import type { DistanceUnit, IsoDate, VolumeBucket, VolumePeriod } from '@openrun/engine';
import type { Format } from '../../format.js';
import { recordDistance } from '../../namedDistances.js';
import type { Plural } from '../../plural.js';
import type { ChangeText } from '../changes.js';
import { DISTANCE_TITLES } from '../distances.js';
import type { PlanText } from './plan.js';
import { fitnessText, paceCheckText } from './progressFitness.js';
import { progressRunText } from './progressRun.js';

type Span = { readonly start: IsoDate; readonly end: IsoDate };

const ALL_TIME = 'All time';

const PERIODS: Record<VolumePeriod, string> = {
  week: 'Week',
  month: 'Month',
  year: 'Year',
  all: 'All',
};

// For screen readers: what the bars of a period are
const BARS: Record<DistanceUnit, Record<VolumePeriod, string>> = {
  km: {
    week: 'Kilometres per day',
    month: 'Kilometres per week',
    year: 'Kilometres per month',
    all: 'Kilometres per year',
  },
  mi: {
    week: 'Miles per day',
    month: 'Miles per week',
    year: 'Miles per month',
    all: 'Miles per year',
  },
};

// Activity and the pages it leads to, and the check of the plan's paces
export function progressText(f: Format, plural: Plural, plan: PlanText, change: ChangeText) {
  const monthName = (date: IsoDate, length: 'narrow' | 'long') =>
    f.month(Number(date.slice(5, 7)) - 1, length);
  const yearOf = (date: IsoDate) => date.slice(0, 4);

  const title = (period: VolumePeriod, { start, end }: Span): string => {
    switch (period) {
      case 'week':
        return f.dateRange(start, end);
      case 'month':
        return f.date(start, 'monthYear');
      case 'year':
        return yearOf(start);
      case 'all':
        return ALL_TIME;
    }
  };

  const spokenBar = (period: VolumePeriod, start: IsoDate): string => {
    switch (period) {
      case 'week':
        return f.date(start, 'dayName');
      case 'month':
        return `week of ${f.date(start, 'short')}`;
      case 'year':
        return monthName(start, 'long');
      case 'all':
        return yearOf(start);
    }
  };

  return {
    run: progressRunText(f, plan),
    fitness: fitnessText(f, change),
    paceCheck: paceCheckText(f),

    unreadable: "Your saved runs couldn't be read, so new runs aren't being saved.",
    dropped: (n: number) =>
      plural(n, {
        one: `${n} saved run couldn't be read.`,
        other: `${n} saved runs couldn't be read.`,
      }),
    // What was run in the month of the date
    monthTotal: (metres: number, date: IsoDate, unit: DistanceUnit) =>
      `${f.volume(metres, unit)} in ${monthName(date, 'long')}`,
    allTime: ALL_TIME,
    // fromHealth: the runs come from Apple Health, so on an iPhone
    since: (date: IsoDate, fromHealth: boolean): string =>
      fromHealth
        ? `This counts every run in Apple Health since ${f.date(date, 'shortYear')}.`
        : `This counts every run since ${f.date(date, 'shortYear')}.`,
    // Of several runs together
    figure: {
      runs: 'Runs',
      distance: plan.session.figure.distance,
      time: plan.session.figure.time,
    },
    noRuns: 'No runs yet.',
    recent: 'Recent',
    seeAll: 'See all activities',

    volume: {
      heading: 'Volume',
      period: 'Period',
      periodOption: PERIODS,
      previous: 'Previous period',
      next: 'Next period',
      title,
      // Under a bar that starts on this date. shortYear: where many years stand side by side
      bar: (period: VolumePeriod, start: IsoDate, shortYear: boolean): string => {
        switch (period) {
          case 'week':
            return f.date(start, 'weekday');
          case 'month':
            return f.date(start, 'short');
          case 'year':
            return monthName(start, 'narrow');
          case 'all':
            return shortYear ? yearOf(start).slice(2) : yearOf(start);
        }
      },
      // For screen readers: the chart. bars: those with runs
      label: (
        period: VolumePeriod,
        span: Span,
        bars: readonly Pick<VolumeBucket, 'start' | 'distanceM'>[],
        unit: DistanceUnit,
      ): string => {
        const when = period === 'all' ? 'all time' : title(period, span);
        const volumes = bars.map(
          (b) => `${spokenBar(period, b.start)} ${f.distanceNumber(b.distanceM, unit)}`,
        );
        return `${BARS[unit][period]}, ${when}: ${volumes.length > 0 ? volumes.join(', ') : 'no runs'}`;
      },
    },

    records: {
      note: 'Your fastest time over each distance, found inside any outdoor run, from openRun or another app.',
      treadmillNote: "Treadmill runs don't count: their distance comes from your wrist.",
      pending: 'Records show once every run has been read.',
      distance: (metres: number): string => DISTANCE_TITLES[recordDistance(metres)],
      noDistance: 'No run this long yet.',
      longest: 'Longest run',
      // With its year when that is not today's
      date: (date: IsoDate, today: IsoDate) =>
        f.date(date, yearOf(date) === yearOf(today) ? 'short' : 'shortYear'),
    },
  };
}
