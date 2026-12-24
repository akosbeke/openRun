import { FEET_PER_METRE, metresPer } from '@plansays/engine';
import type { ActivityRecord, ActivityType, DistanceUnit } from '@plansays/engine';
import type { Amount, Text } from '@plansays/text';
import type { StartTime } from '@plansays/training';

// "18:00", as the language writes it
export function startTime(time: StartTime, text: Text): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return text.format.timeOfDay(hours, minutes);
}

// Quiet facts on one line, or undefined without any
export const factLine = (...facts: readonly (string | undefined)[]): string | undefined =>
  facts.filter((fact) => fact !== undefined).join(' · ') || undefined;

type Sized = Pick<ActivityRecord, 'distanceM' | 'durationS'>;

const showsDistance = (metres: number, unit: DistanceUnit): boolean =>
  Number((metres / metresPer(unit)).toFixed(2)) !== 0;

// An activity's distance, or undefined when it has none that shows as more than zero
export const activityDistance = (
  metres: number | undefined,
  unit: DistanceUnit,
  text: Text,
): string | undefined =>
  metres !== undefined && showsDistance(metres, unit)
    ? text.format.runDistance(metres, unit)
    : undefined;

// The climb of a run or an activity, or undefined when it rounds to zero
export function climbText(
  metres: number | undefined,
  unit: DistanceUnit,
  text: Text,
): string | undefined {
  if (metres === undefined) return undefined;
  const whole = Math.round(unit === 'mi' ? metres * FEET_PER_METRE : metres);
  return whole === 0 ? undefined : text.plan.climb(metres, unit);
}

// How much of it there was: its distance, or its time without one
const activityAmount = ({ distanceM, durationS }: Sized, unit: DistanceUnit): Amount =>
  distanceM !== undefined && showsDistance(distanceM, unit)
    ? { metres: distanceM }
    : { seconds: durationS };

export const activitySize = (activity: Sized, unit: DistanceUnit, text: Text): string =>
  activityDistance(activity.distanceM, unit, text) ?? text.format.activityTime(activity.durationS);

// An activity as the labels of a day name it
export const sized = (
  activity: Sized & Pick<ActivityRecord, 'type'>,
  unit: DistanceUnit,
): { type: ActivityType; amount: Amount } => ({
  type: activity.type,
  amount: activityAmount(activity, unit),
});
