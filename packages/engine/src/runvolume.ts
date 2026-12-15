import { addDays, mondayOf } from './dates.js';
import type { IsoDate, RunSummary } from './types.js';

export type VolumePeriod = 'week' | 'month' | 'year' | 'all';
export type VolumeRun = Pick<RunSummary, 'date' | 'distanceM' | 'movingS'>;

export interface VolumeBucket {
  readonly start: IsoDate;
  readonly end: IsoDate; // inclusive
  readonly distanceM: number;
  readonly future: boolean; // start > today
}

export interface PeriodVolume {
  readonly start: IsoDate; // 'all': the first run's date, or today without runs
  readonly end: IsoDate; // inclusive; 'all': today, or the last run's date when later
  readonly distanceM: number;
  readonly movingS: number;
  readonly runs: number;
  readonly buckets: readonly VolumeBucket[];
}

interface Range {
  readonly start: IsoDate;
  readonly end: IsoDate;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const monthStart = (year: number, month: number): IsoDate => `${year}-${pad(month)}-01`;

// month is 1-12 and may step one past either end
function shiftMonth(year: number, month: number, by: number): IsoDate {
  const index = year * 12 + (month - 1) + by;
  return monthStart(Math.floor(index / 12), (index % 12) + 1);
}

function monthRange(year: number, month: number): Range {
  return { start: monthStart(year, month), end: addDays(shiftMonth(year, month, 1), -1) };
}

const yearOf = (d: IsoDate): number => Number(d.slice(0, 4));
const monthOf = (d: IsoDate): number => Number(d.slice(5, 7));
const yearRange = (year: number): Range => ({ start: `${year}-01-01`, end: `${year}-12-31` });

function weekRanges(period: Range): Range[] {
  const ranges: Range[] = [];
  for (let start = period.start; start <= period.end; start = addDays(mondayOf(start), 7)) {
    const end = addDays(mondayOf(start), 6);
    ranges.push({ start, end: end < period.end ? end : period.end });
  }
  return ranges;
}

export function periodVolume(
  runs: readonly VolumeRun[],
  period: VolumePeriod,
  anchor: IsoDate,
  today: IsoDate,
): PeriodVolume {
  let span: Range;
  let ranges: Range[];
  if (period === 'week') {
    const start = mondayOf(anchor);
    span = { start, end: addDays(start, 6) };
    ranges = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(start, i);
      return { start: day, end: day };
    });
  } else if (period === 'month') {
    span = monthRange(yearOf(anchor), monthOf(anchor));
    ranges = weekRanges(span);
  } else if (period === 'year') {
    const year = yearOf(anchor);
    span = yearRange(year);
    ranges = Array.from({ length: 12 }, (_, i) => monthRange(year, i + 1));
  } else {
    const dates = runs.map((r) => r.date).sort();
    const first = dates[0] ?? today;
    const last = dates.at(-1) ?? today;
    span = { start: first, end: last > today ? last : today };
    ranges = [];
    for (let y = yearOf(first); y <= yearOf(span.end); y++) ranges.push(yearRange(y));
  }

  const within = (r: Range) => (run: VolumeRun) => run.date >= r.start && run.date <= r.end;
  const counted = runs.filter(within(span));
  return {
    ...span,
    distanceM: counted.reduce((sum, r) => sum + r.distanceM, 0),
    movingS: counted.reduce((sum, r) => sum + r.movingS, 0),
    runs: counted.length,
    buckets: ranges.map((range) => ({
      ...range,
      distanceM: counted.filter(within(range)).reduce((sum, r) => sum + r.distanceM, 0),
      future: range.start > today,
    })),
  };
}

// The start of the adjacent week, month or year
export function shiftPeriod(
  period: Exclude<VolumePeriod, 'all'>,
  anchor: IsoDate,
  by: 1 | -1,
): IsoDate {
  if (period === 'week') return addDays(mondayOf(anchor), 7 * by);
  if (period === 'month') return shiftMonth(yearOf(anchor), monthOf(anchor), by);
  return `${yearOf(anchor) + by}-01-01`;
}
