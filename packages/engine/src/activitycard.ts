import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate } from './library.js';
import { activityLoad, runLoad } from './load.js';
import type { LoadHr } from './load.js';
import { runById } from './log.js';
import { checkedInput, checkedProposal, isoDate, plannedId } from './operations.js';
import { canEase, easeSession, isEasable, shortenLimits, shortenSession } from './shorten.js';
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
    .filter(
      (s) =>
        !waiting.includes(s.id) &&
        plannedId(s) !== plan.activityDismissed?.plannedId &&
        isLongOrQuality(s) &&
        isEasable(plan, s.id, today),
    )
    .map((run) => ({ run, load: runLoad(run, plan.profile) }));
  let best: ActivitySuggestion | undefined;
  for (const a of activities) {
    if (a.date !== today && a.date !== yesterday) continue;
    if (a.durationS < ACTIVITY_CARD_MIN_S) continue;
    const load = activityLoad(a, hr, plan.profile.vdot);
    for (const { run, load: planned } of runs) {
      if (run.date !== a.date && run.date !== addDays(a.date, 1)) continue;
      const ratio = load / planned;
      if (ratio < ACTIVITY_CARD_RATIO || (best && ratio <= best.ratio)) continue;
      const limits = shortenLimits(plan, run.id, today);
      const canShorten =
        limits !== undefined && Math.round(limits.currentS * ACTIVITY_SHORTEN_TO) > limits.minS;
      const easable = canEase(plan, run.id, today);
      if (!canShorten && !easable) continue;
      best = {
        activityId: a.id,
        sessionId: run.id,
        run: runKind(run),
        ratio,
        comparison: activityComparison(ratio),
        when: a.date === today ? 'today' : 'yesterday',
        runDay: run.date === today ? 'today' : 'tomorrow',
        canShorten,
        canEase: easable,
      };
    }
  }
  return best;
}

export function dismissActivitySuggestion(plan: Plan, sessionId: string): Plan {
  if (typeof sessionId !== 'string' || sessionId === '' || sessionId.length > MAX_RUN_ID_LENGTH) {
    throw new InvalidRequestError(
      'sessionId',
      `must be a text of 1-${MAX_RUN_ID_LENGTH} characters`,
    );
  }
  const run = runById(plan, sessionId);
  if (!run)
    throw new InvalidRequestError('sessionId', 'is not a run of the plan', {
      code: 'session-not-in-plan',
    });
  return { ...plan, activityDismissed: { plannedId: plannedId(run) } };
}

// Acting on the card is an answer to it: the run is not offered again
const answered = (plan: Plan, proposal: Proposal, sessionId: string): Proposal => {
  const run = runById(proposal.proposed, sessionId);
  if (!run) throw new Error(`run ${sessionId} is gone from its own proposal`);
  return checkedProposal(plan, {
    ...proposal.proposed,
    activityDismissed: { plannedId: plannedId(run) },
  });
};

export function shortenForActivity(
  plan: Plan,
  s: ActivitySuggestion,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  const limits = shortenLimits(plan, s.sessionId, today, waiting);
  if (!limits)
    throw new InvalidRequestError('sessionId', 'cannot be shortened', { code: 'cannot-shorten' });
  const seconds = Math.max(limits.minS, Math.round(limits.currentS * ACTIVITY_SHORTEN_TO));
  return answered(
    plan,
    shortenSession(plan, s.sessionId, { seconds }, today, waiting),
    s.sessionId,
  );
}

export const easeForActivity = (
  plan: Plan,
  s: ActivitySuggestion,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal => answered(plan, easeSession(plan, s.sessionId, today, waiting), s.sessionId);
