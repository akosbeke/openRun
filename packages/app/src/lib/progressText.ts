import { isAppleSource } from '@plansays/engine';
import type { DistanceUnit, IsoDate, RunSummary, VolumeRun } from '@plansays/engine';
import type { Text } from '@plansays/text';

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

export function runName(
  { planned, source }: Pick<RunSummary, 'planned' | 'source'>,
  text: Text,
): string {
  if (planned) return text.runName(planned.nameId);
  const { unplannedRun } = text.shared;
  return isAppleSource(source.bundleId) ? unplannedRun : `${unplannedRun} · ${source.app}`;
}
