import { FEET_PER_METRE, metresPer } from '@openrun/engine';
import type { ActivityRecord, DistanceUnit, SessionLog, SkipReason } from '@openrun/engine';
import type { Text } from '@openrun/text';

// An activity's distance, or undefined when it has none that shows as more than zero
export function activityDistance(
  metres: number | undefined,
  unit: DistanceUnit,
  text: Text,
): string | undefined {
  if (metres === undefined) return undefined;
  return Number((metres / metresPer(unit)).toFixed(2)) === 0
    ? undefined
    : text.format.runDistance(metres, unit);
}

// The climb of a run or an activity, or undefined when it rounds to zero
export function climbText(
  metres: number | undefined,
  unit: DistanceUnit,
  text: Text,
): string | undefined {
  if (metres === undefined) return undefined;
  const whole = Math.round(unit === 'mi' ? metres * FEET_PER_METRE : metres);
  return whole === 0 ? undefined : text.format.climb(metres, unit);
}

// How much of it there was: its distance, or its time without one
export const activitySize = (
  { distanceM, durationS }: Pick<ActivityRecord, 'distanceM' | 'durationS'>,
  unit: DistanceUnit,
  text: Text,
): string => activityDistance(distanceM, unit, text) ?? text.format.activityTime(durationS);

export const SKIP_WORDS: Record<SkipReason, string> = {
  ill: 'ill',
  injured: 'injured',
  noTime: 'no time',
  tiredOrSore: 'tired or sore',
  other: 'other',
};

export const SKIP_LABELS: Record<SkipReason, string> = {
  ill: 'Ill',
  injured: 'Injured',
  noTime: 'No time',
  tiredOrSore: 'Tired or sore',
  other: 'Other',
};

export function formatLog(log: SessionLog): string {
  if (log.status === 'skipped') {
    return ['Skipped', log.skipReason && SKIP_WORDS[log.skipReason]].filter(Boolean).join(' · ');
  }
  return ['Done', log.where, log.effort !== undefined && `effort ${log.effort}`]
    .filter(Boolean)
    .join(' · ');
}
