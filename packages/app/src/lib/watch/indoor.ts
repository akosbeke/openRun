import { chainEnd } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import { findSession } from '../dates';
import type { PlanStorage } from '../planStore';

export const INDOOR_KEY = 'plansays.watch.indoor';

export function loadIndoor(storage: Pick<PlanStorage, 'getItem'>): string[] {
  const stored = storage.getItem(INDOOR_KEY);
  if (stored === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    console.warn(`Ignoring the saved treadmill choice: ${e.message}`);
    return [];
  }
  return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
}

export function saveIndoor(storage: Pick<PlanStorage, 'setItem'>, ids: readonly string[]): boolean {
  return storage.setItem(INDOOR_KEY, JSON.stringify(ids));
}

export function pruneIndoor(ids: readonly string[], plan: Plan, today: IsoDate): string[] {
  return ids.filter((id) => {
    const session = findSession(plan, id);
    return session !== undefined && session.date >= today;
  });
}

// A choice on a session of `current` after `next` takes over would apply to the follower's session
// of the same id
export function pruneTakenOver(ids: readonly string[], current: Plan, next?: Plan): string[] {
  if (next === undefined) return [...ids];
  const end = chainEnd(current, next);
  return ids.filter((id) => {
    const session = findSession(current, id);
    return session === undefined || session.date <= end;
  });
}
