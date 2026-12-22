import { RECORD_DISTANCES_M, isAppleSource } from '@openrun/engine';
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

// iso: a date or its month, such as 2026-12
const monthName = (iso: string, text: Text, length: 'narrow' | 'long'): string =>
  text.format.month(Number(iso.slice(5, 7)) - 1, length);

export function monthLine(
  runs: readonly VolumeRun[],
  today: IsoDate,
  unit: DistanceUnit,
  text: Text,
): string | undefined {
  const month = runs.filter((r) => r.date.slice(0, 7) === today.slice(0, 7));
  if (month.length === 0) return undefined;
  const metres = month.reduce((sum, r) => sum + r.distanceM, 0);
  return `${text.format.volume(metres, unit)} in ${monthName(today, text, 'long')}`;
}

export const recordDate = (date: IsoDate, today: IsoDate, text: Text): string =>
  text.format.date(date, date.slice(0, 4) === today.slice(0, 4) ? 'short' : 'shortYear');

export function periodTitle(period: VolumePeriod, v: PeriodVolume, text: Text): string {
  switch (period) {
    case 'week':
      return text.format.dateRange(v.start, v.end);
    case 'month':
      return text.format.date(v.start, 'monthYear');
    case 'year':
      return v.start.slice(0, 4);
    case 'all':
      return 'All time';
  }
}

// Eight years or more shorten to two digits
export function bucketLabel(
  period: VolumePeriod,
  b: VolumeBucket,
  count: number,
  text: Text,
): string {
  switch (period) {
    case 'week':
      return text.format.date(b.start, 'weekday');
    case 'month':
      return text.format.date(b.start, 'short');
    case 'year':
      return monthName(b.start, text, 'narrow');
    case 'all':
      return b.start.slice(count > 7 ? 2 : 0, 4);
  }
}

function spokenBucket(period: VolumePeriod, b: VolumeBucket, text: Text): string {
  switch (period) {
    case 'week':
      return text.format.date(b.start, 'dayName');
    case 'month':
      return `week of ${text.format.date(b.start, 'short')}`;
    case 'year':
      return monthName(b.start, text, 'long');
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

export function volumeLabel(
  period: VolumePeriod,
  v: PeriodVolume,
  unit: DistanceUnit,
  text: Text,
): string {
  const distances = unit === 'mi' ? 'Miles' : 'Kilometres';
  const title = period === 'all' ? 'all time' : periodTitle(period, v, text);
  const parts = v.buckets
    .filter((b) => !b.future && b.distanceM > 0)
    .map(
      (b) => `${spokenBucket(period, b, text)} ${text.format.distanceNumber(b.distanceM, unit)}`,
    );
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
