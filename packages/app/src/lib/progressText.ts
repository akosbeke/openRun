import { RECORD_DISTANCES_M, isAppleSource } from '@openrun/engine';
import type {
  IsoDate,
  PeriodVolume,
  RunSummary,
  VolumeBucket,
  VolumePeriod,
} from '@openrun/engine';
import { formatDate, formatDateRange } from './format';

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

export function formatVolumeKm(metres: number): string {
  const tenths = Math.round(metres / 100);
  return tenths < 1000
    ? (tenths / 10).toFixed(1)
    : Math.round(metres / 1000).toLocaleString('en-GB');
}

export function formatHours(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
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
      return `${monthName(v.start)} ${v.start.slice(0, 4)}`;
    case 'year':
      return v.start.slice(0, 4);
    case 'all':
      return 'All time';
  }
}

export function bucketLabel(period: VolumePeriod, b: VolumeBucket): string {
  switch (period) {
    case 'week':
      return formatDate(b.start, 'weekday');
    case 'month':
      return formatDate(b.start, 'short');
    case 'year':
      return monthName(b.start).charAt(0);
    case 'all':
      return b.start.slice(0, 4);
  }
}

const compactKm = (metres: number): string => String(Number((metres / 1000).toFixed(1)));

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

const UNIT: Record<VolumePeriod, string> = {
  week: 'day',
  month: 'week',
  year: 'month',
  all: 'year',
};

export function volumeLabel(period: VolumePeriod, v: PeriodVolume): string {
  const title = period === 'all' ? 'all time' : periodTitle(period, v);
  const parts = v.buckets
    .filter((b) => !b.future && b.distanceM > 0)
    .map((b) => `${spokenBucket(period, b)} ${compactKm(b.distanceM)}`);
  return `Kilometres per ${UNIT[period]}, ${title}: ${parts.length > 0 ? parts.join(', ') : 'no runs'}`;
}

const RECORD_NAMES = ['1K', '1 mile', '5K', '10K', 'Half marathon', 'Marathon'] as const;

export function recordName(distanceM: number): string {
  const name = RECORD_NAMES[RECORD_DISTANCES_M.indexOf(distanceM)];
  if (name === undefined) throw new Error(`Not a record distance: ${distanceM}`);
  return name;
}

export function runName({ planned, source }: Pick<RunSummary, 'planned' | 'source'>): string {
  if (planned) return planned.sessionName;
  return isAppleSource(source.bundleId) ? 'Run' : `Run · ${source.app}`;
}

export const longestText = (metres: number): string => `${formatVolumeKm(metres)} km`;
