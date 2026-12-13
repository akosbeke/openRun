import { easeOff, easingEnd, goAway, tripReach } from './adjust.js';
import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { SKIP_AWAY_DAYS, SKIP_EASE_DAYS, SKIP_WINDOW_DAYS } from './tables.js';
import type { IsoDate, Plan, SessionLog, SkipReason, SkipSuggestion } from './types.js';

type BodyReason = SkipSuggestion['reason'];
const BODY_REASONS: readonly SkipReason[] = ['ill', 'injured', 'tiredOrSore'];

const isBodySkip = (l: SessionLog): l is SessionLog & { skipReason: BodyReason } =>
  l.status === 'skipped' && l.skipReason !== undefined && BODY_REASONS.includes(l.skipReason);

function adjusted(plan: Plan, today: IsoDate): boolean {
  return (plan.adjustments ?? []).some((r) =>
    r.kind === 'away'
      ? r.trip.start <= today && today <= tripReach(plan, r.trip)
      : r.kind === 'easing' && r.window.start <= today && today <= easingEnd(r.window),
  );
}

// The newest body-related skip of the last few days offers a prefilled trip or easing
export function skipSuggestion(plan: Plan, today: IsoDate): SkipSuggestion | undefined {
  const log = plan.log ?? [];
  const from = addDays(today, -(SKIP_WINDOW_DAYS - 1));
  const skipped = log
    .filter(isBodySkip)
    .filter((l) => from <= l.date && l.date <= today)
    .at(-1);
  if (!skipped) return undefined;
  if (log.some((l) => l.status === 'done' && l.date > skipped.date)) return undefined;
  const dismissed = plan.skipDismissed;
  if (dismissed?.sessionId === skipped.sessionId && dismissed.reason === skipped.skipReason) {
    return undefined;
  }
  if (adjusted(plan, today)) return undefined;

  const dayAfter = addDays(skipped.date, 1);
  const start = dayAfter > today ? dayAfter : today;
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
  if (!suggestion) throw new InvalidRequestError('plan', 'has no skip suggestion to dismiss');
  return {
    ...plan,
    skipDismissed: { sessionId: suggestion.sessionId, reason: suggestion.reason },
  };
}
