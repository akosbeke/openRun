import { isAppleSource } from '@openrun/engine';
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

export function monthLine(
  runs: readonly VolumeRun[],
  today: IsoDate,
  unit: DistanceUnit,
  text: Text,
): string | undefined {
  const month = runs.filter((r) => r.date.slice(0, 7) === today.slice(0, 7));
  if (month.length === 0) return undefined;
  const metres = month.reduce((sum, r) => sum + r.distanceM, 0);
  return text.progress.monthTotal(metres, today, unit);
}

// Eight years or more shorten to two digits
export const bucketLabel = (
  period: VolumePeriod,
  b: VolumeBucket,
  count: number,
  text: Text,
): string => text.progress.volume.bar(period, b.start, count > 7);

export const volumeLabel = (
  period: VolumePeriod,
  v: PeriodVolume,
  unit: DistanceUnit,
  text: Text,
): string =>
  text.progress.volume.label(
    period,
    v,
    v.buckets.filter((b) => !b.future && b.distanceM > 0),
    unit,
  );

export function runName(
  { planned, source }: Pick<RunSummary, 'planned' | 'source'>,
  text: Text,
): string {
  if (planned) return text.runName(planned.nameId);
  const { unplannedRun } = text.shared;
  return isAppleSource(source.bundleId) ? unplannedRun : `${unplannedRun} · ${source.app}`;
}
