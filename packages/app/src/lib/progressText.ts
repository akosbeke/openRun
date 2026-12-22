import { RECORD_DISTANCES_M, isAppleSource, metresPer } from '@openrun/engine';
import type {
  DistanceUnit,
  IsoDate,
  PeriodVolume,
  RunSummary,
  VolumeBucket,
  VolumePeriod,
  VolumeRun,
} from '@openrun/engine';
import type { Text } from '@openrun/text';
import { distanceNumber, formatDate, formatDateRange } from './format';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function monthName(iso: string): string {
  const name = MONTH_NAMES[Number(iso.slice(5, 7)) - 1];
  if (name === undefined) throw new Error(`Not a date: ${iso}`);
  return name;
}

// "December 2026"
export const monthTitle = (iso: string): string => `${monthName(iso)} ${iso.slice(0, 4)}`;

export function formatVolume(metres: number, unit: DistanceUnit): string {
  const tenths = Math.round(metres / (metresPer(unit) / 10));
  return tenths < 1000
    ? (tenths / 10).toFixed(1)
    : Math.round(metres / metresPer(unit)).toLocaleString('en-GB');
}

export function formatHours(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

export function monthLine(
  runs: readonly VolumeRun[],
  today: IsoDate,
  unit: DistanceUnit,
): string | undefined {
  const month = runs.filter((r) => r.date.slice(0, 7) === today.slice(0, 7));
  if (month.length === 0) return undefined;
  const metres = month.reduce((sum, r) => sum + r.distanceM, 0);
  return `${formatVolume(metres, unit)} ${unit} in ${monthName(today)}`;
}

export function recordDate(date: IsoDate, today: IsoDate): string {
  const short = formatDate(date, 'short');
  return date.slice(0, 4) === today.slice(0, 4) ? short : `${short} ${date.slice(0, 4)}`;
}

export function periodTitle(period: VolumePeriod, v: PeriodVolume): string {
  switch (period) {
    case 'week':
      return formatDateRange(v.start, v.end);
    case 'month':
      return monthTitle(v.start);
    case 'year':
      return v.start.slice(0, 4);
    case 'all':
      return 'All time';
  }
}

// Eight years or more shorten to two digits
export function bucketLabel(period: VolumePeriod, b: VolumeBucket, count: number): string {
  switch (period) {
    case 'week':
      return formatDate(b.start, 'weekday');
    case 'month':
      return formatDate(b.start, 'short');
    case 'year':
      return monthName(b.start).charAt(0);
    case 'all':
      return b.start.slice(count > 7 ? 2 : 0, 4);
  }
}

function spokenBucket(period: VolumePeriod, b: VolumeBucket): string {
  switch (period) {
    case 'week':
      return formatDate(b.start, 'dayName');
    case 'month':
      return `week of ${formatDate(b.start, 'short')}`;
    case 'year':
      return monthName(b.start);
    case 'all':
      return b.start.slice(0, 4);
  }
}

const BUCKET: Record<VolumePeriod, string> = {
  week: 'day',
  month: 'week',
  year: 'month',
  all: 'year',
};

export function volumeLabel(period: VolumePeriod, v: PeriodVolume, unit: DistanceUnit): string {
  const distances = unit === 'mi' ? 'Miles' : 'Kilometres';
  const title = period === 'all' ? 'all time' : periodTitle(period, v);
  const parts = v.buckets
    .filter((b) => !b.future && b.distanceM > 0)
    .map((b) => `${spokenBucket(period, b)} ${distanceNumber(b.distanceM, unit)}`);
  return `${distances} per ${BUCKET[period]}, ${title}: ${parts.length > 0 ? parts.join(', ') : 'no runs'}`;
}

const RECORD_NAMES = ['1K', '1 mile', '5K', '10K', 'Half marathon', 'Marathon'] as const;

export function recordName(distanceM: number): string {
  const name = RECORD_NAMES[RECORD_DISTANCES_M.indexOf(distanceM)];
  if (name === undefined) throw new Error(`Not a record distance: ${distanceM}`);
  return name;
}

export function runName(
  { planned, source }: Pick<RunSummary, 'planned' | 'source'>,
  text: Text,
): string {
  if (planned) return text.runName(planned.nameId);
  return isAppleSource(source.bundleId) ? 'Run' : `Run · ${source.app}`;
}

export const longestText = (metres: number, unit: DistanceUnit): string =>
  `${formatVolume(metres, unit)} ${unit}`;
