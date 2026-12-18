import {
  InvalidRequestError,
  MAX_SOURCE_LENGTH,
  checkActivityRecord,
  sourceApp,
} from '@openrun/engine';
import type { ActivityRecord, IsoDate } from '@openrun/engine';
import type { NativeActivity } from '@openrun/capacitor-watch';
import { localToday } from '../dates';

const OPTIONAL = ['distanceM', 'avgHr', 'maxHr', 'ascentM'] as const;
type Optional = (typeof OPTIONAL)[number];

// The record with as much of Health's data as the engine accepts: an optional field out of range
// is dropped with a warning and the activity kept. undefined, with a warning, when the core (id,
// times, type, duration) fails. The source keeps the app's label, as runs do.
export function activityOf(a: NativeActivity, date: IsoDate): ActivityRecord | undefined {
  const core = {
    id: a.workoutId,
    source: {
      bundleId: a.source.bundleId.slice(0, MAX_SOURCE_LENGTH),
      app: sourceApp(a.source.bundleId, a.source.name).slice(0, MAX_SOURCE_LENGTH),
    },
    start: a.start,
    end: a.end,
    date,
    type: a.type,
    durationS: a.durationS,
  };
  let extras: Partial<Record<Optional, number>> = {};
  for (const name of OPTIONAL) if (a[name] !== undefined) extras[name] = a[name];
  // Each retry drops one field, so the loop ends
  for (;;) {
    try {
      return checkActivityRecord({ ...core, ...extras });
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      const dropped = OPTIONAL.find((name) => e.field === `activity.${name}` && name in extras);
      if (dropped === undefined) {
        console.warn(`Keeping no record of the activity ${a.workoutId}: ${e.field} ${e.message}`);
        return undefined;
      }
      console.warn(
        `Keeping the activity ${a.workoutId} without its ${dropped}: ${e.field} ${e.message}`,
      );
      extras = Object.fromEntries(Object.entries(extras).filter(([name]) => name !== dropped));
    }
  }
}

// The records of the found activities; one that cannot be recorded is left out with a warning
export function activityRecordsOf(found: readonly NativeActivity[]): ActivityRecord[] {
  return found.flatMap((a) => {
    const ended = Date.parse(a.end);
    if (Number.isNaN(ended)) {
      console.warn(`Keeping no record of the activity ${a.workoutId}: the end is not a time`);
      return [];
    }
    const record = activityOf(a, localToday(new Date(ended)));
    return record === undefined ? [] : [record];
  });
}
