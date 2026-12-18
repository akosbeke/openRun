import { checkedSource, instant, text } from './activity.js';
import { InvalidRequestError } from './errors.js';
import { isoDate } from './operations.js';
import {
  HR_SAMPLE_RANGE,
  MAX_ACTIVITY_M,
  MAX_ACTIVITY_S,
  MAX_CLIMB_M,
  MAX_RUN_ID_LENGTH,
} from './tables.js';
import type { ActivityRecord, ActivityType } from './types.js';
import { num, object, oneOf } from './validate.js';

export const ACTIVITY_TYPES: readonly ActivityType[] = [
  'walk',
  'hike',
  'cycle',
  'swim',
  'row',
  'elliptical',
  'stairs',
  'crossCountrySki',
  'downhillSki',
  'snowboard',
  'strength',
  'hiit',
  'yoga',
  'pilates',
  'dance',
  'climbing',
  'paddle',
  'teamSport',
  'racketSport',
  'other',
];

const ACTIVITY_FIELDS = [
  'id',
  'source',
  'start',
  'end',
  'date',
  'type',
  'durationS',
  'distanceM',
  'avgHr',
  'maxHr',
  'ascentM',
] as const;

export function checkActivityRecord(v: unknown): ActivityRecord {
  const a = object(v, 'activity', ACTIVITY_FIELDS);
  const id = text(a.id, 'activity.id', MAX_RUN_ID_LENGTH);
  const source = checkedSource(a.source, 'activity.source');
  const start = instant(a.start, 'activity.start');
  if (instant(a.end, 'activity.end') < start) {
    throw new InvalidRequestError('activity.end', 'must not be before the start');
  }
  const date = isoDate(a.date, 'activity.date');
  const type = oneOf(a.type, 'activity.type', ACTIVITY_TYPES);
  const durationS = num(a.durationS, 'activity.durationS', 0, MAX_ACTIVITY_S);
  const distanceM =
    a.distanceM === undefined
      ? undefined
      : num(a.distanceM, 'activity.distanceM', 0, MAX_ACTIVITY_M);
  const avgHr =
    a.avgHr === undefined
      ? undefined
      : num(a.avgHr, 'activity.avgHr', HR_SAMPLE_RANGE.min, HR_SAMPLE_RANGE.max);
  const maxHr =
    a.maxHr === undefined
      ? undefined
      : num(a.maxHr, 'activity.maxHr', avgHr ?? HR_SAMPLE_RANGE.min, HR_SAMPLE_RANGE.max);
  const ascentM =
    a.ascentM === undefined ? undefined : num(a.ascentM, 'activity.ascentM', 0, MAX_CLIMB_M);
  return {
    id,
    source,
    start: a.start as string,
    end: a.end as string,
    date,
    type,
    durationS,
    ...(distanceM !== undefined && { distanceM }),
    ...(avgHr !== undefined && { avgHr }),
    ...(maxHr !== undefined && { maxHr }),
    ...(ascentM !== undefined && { ascentM }),
  };
}
