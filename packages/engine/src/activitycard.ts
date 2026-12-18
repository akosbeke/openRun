import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate } from './library.js';
import { activityLoad, runLoad } from './load.js';
import type { LoadHr } from './load.js';
import { checkedInput, isoDate } from './operations.js';
import { isEasable, shortenLimits, shortenSession } from './shorten.js';
import {
  ACTIVITY_CARD_MIN_S,
  ACTIVITY_CARD_RATIO,
  ACTIVITY_SHORTEN_TO,
  MAX_RUN_ID_LENGTH,
} from './tables.js';
import type {
  ActivityRecord,
  ActivitySuggestion,
  IsoDate,
  Plan,
  Proposal,
  RunSession,
} from './types.js';

const HARDER = 1.2;
const ABOUT_AS = 0.8;

export const activityComparison = (ratio: number): ActivitySuggestion['comparison'] =>
  ratio >= HARDER ? 'harder' : ratio >= ABOUT_AS ? 'aboutAs' : 'nearly';

const isLongOrQuality = (s: RunSession): boolean => {
  const { role } = getTemplate(s.templateId);
  return role === 'long' || role === 'quality';
};

const runKind = (s: RunSession): 'long' | 'quality' =>
  getTemplate(s.templateId).role === 'long' ? 'long' : 'quality';

// A big activity today or yesterday, as hard as a coming long or quality run, offers to ease it
export function activitySuggestion(
  plan: Plan,
  activities: readonly ActivityRecord[],
  hr: LoadHr,
  today: IsoDate,
  waiting: readonly string[] = [],
): ActivitySuggestion | undefined {
  checkedInput(plan);
  isoDate(today, 'today');
  const yesterday = addDays(today, -1);
  const runs = plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is RunSession => s.kind === 'run')
    .filter((s) => !waiting.includes(s.id) && isLongOrQuality(s) && isEasable(plan, s.id, today))
    .map((run) => ({ run, load: runLoad(run, plan.profile) }));
  let best: ActivitySuggestion | undefined;
  for (const a of activities) {
    if (a.date !== today && a.date !== yesterday) continue;
    if (a.durationS < ACTIVITY_CARD_MIN_S || a.id === plan.activityDismissed?.activityId) continue;
    const load = activityLoad(a, hr, plan.profile.vdot);
    for (const { run, load: planned } of runs) {
      if (run.date !== a.date && run.date !== addDays(a.date, 1)) continue;
      const ratio = load / planned;
      if (ratio < ACTIVITY_CARD_RATIO || (best && ratio <= best.ratio)) continue;
      const limits = shortenLimits(plan, run.id, today);
      best = {
        activityId: a.id,
        sessionId: run.id,
        run: runKind(run),
        ratio,
        comparison: activityComparison(ratio),
        when: a.date === today ? 'today' : 'yesterday',
        runDay: run.date === today ? 'today' : 'tomorrow',
        canShorten:
          limits !== undefined && Math.round(limits.currentS * ACTIVITY_SHORTEN_TO) > limits.minS,
      };
    }
  }
  return best;
}

export function dismissActivitySuggestion(plan: Plan, activityId: string): Plan {
  if (
    typeof activityId !== 'string' ||
    activityId === '' ||
    activityId.length > MAX_RUN_ID_LENGTH
  ) {
    throw new InvalidRequestError(
      'activityId',
      `must be a text of 1-${MAX_RUN_ID_LENGTH} characters`,
    );
  }
  return { ...plan, activityDismissed: { activityId } };
}

export function shortenForActivity(plan: Plan, s: ActivitySuggestion, today: IsoDate): Proposal {
  const limits = shortenLimits(plan, s.sessionId, today);
  if (!limits) throw new InvalidRequestError('sessionId', 'cannot be shortened');
  const seconds = Math.max(limits.minS, Math.round(limits.currentS * ACTIVITY_SHORTEN_TO));
  return shortenSession(plan, s.sessionId, { seconds }, today);
}
