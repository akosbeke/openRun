import { easeOff, goAway, realignReach, tripReach } from './adjust.js';
import { addDays, windowEnd } from './dates.js';
import { EngineFaultError, InvalidRequestError } from './errors.js';
import { checkedInput, isoDate } from './operations.js';
import { SKIP_AWAY_DAYS, SKIP_EASE_DAYS, SKIP_WINDOW_DAYS } from './tables.js';
import type { IsoDate, Plan, SessionLog, SkipReason, SkipSuggestion } from './types.js';

type BodyReason = SkipSuggestion['reason'];
const BODY_REASONS: readonly SkipReason[] = ['ill', 'injured', 'tiredOrSore'];

const isBodySkip = (l: SessionLog): l is SessionLog & { skipReason: BodyReason } =>
  l.status === 'skipped' && l.skipReason !== undefined && BODY_REASONS.includes(l.skipReason);

// A recorded trip or realign (with its return ramp) or easing covers one of the days
export function adjusted(plan: Plan, days: readonly IsoDate[]): boolean {
  return (plan.adjustments ?? []).some((r) =>
    days.some((d) => {
      switch (r.kind) {
        case 'away':
          return r.trip.start <= d && d <= tripReach(plan, r.trip);
        case 'easing':
          return r.window.start <= d && d <= windowEnd(r.window);
        case 'realign':
          return r.from <= d && d <= realignReach(plan, r);
        case 'days':
        case 'style':
        case 'unit':
        case 'heat':
        case 'altitude':
        case 'activity':
          return false;
        default: {
          const unknown: never = r;
          throw new EngineFaultError(
            'uncovered-record',
            `Uncovered record kind ${JSON.stringify(unknown)}`,
          );
        }
      }
    }),
  );
}

// The newest body-related skip of the last few days offers a prefilled trip or easing
export function skipSuggestion(plan: Plan, today: IsoDate): SkipSuggestion | undefined {
  checkedInput(plan);
  isoDate(today, 'today');
  const log = plan.log ?? [];
  const from = addDays(today, -(SKIP_WINDOW_DAYS - 1));
  const dismissed = plan.skipDismissed;
  const dismissedDate = log.find((l) => l.sessionId === dismissed?.sessionId)?.date;
  // A dismissal also covers the older skips before it
  const skipped = log
    .filter(isBodySkip)
    .filter((l) => from <= l.date && l.date <= today)
    .filter(
      (l) =>
        dismissedDate === undefined ||
        l.date > dismissedDate ||
        l.sessionId === dismissed?.sessionId,
    )
    .at(-1);
  if (!skipped) return undefined;
  if (log.some((l) => l.status === 'done' && l.date > skipped.date)) return undefined;
  if (dismissed?.sessionId === skipped.sessionId && dismissed.reason === skipped.skipReason) {
    return undefined;
  }
  const dayAfter = addDays(skipped.date, 1);
  const start = dayAfter > today ? dayAfter : today;
  // Once the change is applied it covers today or the prefill's start
  if (adjusted(plan, [today, start])) return undefined;

  const { sessionId, skipReason: reason } = skipped;
  const suggestion: SkipSuggestion =
    reason === 'tiredOrSore'
      ? { sessionId, reason, kind: 'easing', window: { start, days: SKIP_EASE_DAYS } }
      : {
          sessionId,
          reason,
          kind: 'away',
          trip: { start, end: addDays(start, SKIP_AWAY_DAYS - 1), running: 'none' },
        };
  try {
    if (suggestion.kind === 'away') goAway(plan, suggestion.trip, today);
    else easeOff(plan, suggestion.window, today);
  } catch (e) {
    if (e instanceof InvalidRequestError) return undefined;
    throw e;
  }
  return suggestion;
}

export function dismissSkipSuggestion(plan: Plan, today: IsoDate): Plan {
  const suggestion = skipSuggestion(plan, today);
  if (!suggestion)
    throw new InvalidRequestError('plan', 'has no skip suggestion to dismiss', {
      code: 'no-suggestion',
    });
  return {
    ...plan,
    skipDismissed: { sessionId: suggestion.sessionId, reason: suggestion.reason },
  };
}
