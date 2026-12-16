import { applyRealign, realignReach } from './adjust.js';
import { addDays, daysBetween, mondayOf } from './dates.js';
import { EngineError, InvalidRequestError } from './errors.js';
import { doneDays } from './log.js';
import { checkedInput, checkedProposal, isoDate } from './operations.js';
import { adjusted, skipSuggestion } from './skip.js';
import {
  MISSED_MIN_DAYS_OFF,
  MISSED_MIN_RUNS,
  MISSED_WINDOW_DAYS,
  REALIGN_LATE_DAYS_OFF,
  REALIGN_MAX_DAYS_OFF,
} from './tables.js';
import type { IsoDate, MissedSuggestion, Plan, Proposal, Session } from './types.js';

// The newest done run's date; with none, the day before the plan starts
function lastDone(plan: Plan): IsoDate {
  const first = plan.weeks[0]?.startDate;
  if (!first) throw new InvalidRequestError('plan', 'has no weeks');
  return (plan.log ?? [])
    .filter((l) => l.status === 'done')
    .reduce((last, l) => (l.date > last ? l.date : last), addDays(first, -1));
}

// Days from the last done run up to and including yesterday; with none, from the plan's start
export function daysOff(plan: Plan, today: IsoDate): number {
  return daysBetween(lastDone(plan), today) - 1;
}

// The gap is long, or the ramp runs into the taper
function late(
  plan: Plan,
  record: { readonly from: IsoDate; readonly daysOff: number },
  days: number,
): boolean {
  if (days >= REALIGN_LATE_DAYS_OFF) return true;
  const taper = plan.weeks.find((w) => w.phase === 'taper');
  return taper !== undefined && realignReach(plan, record) >= taper.startDate;
}

export function easeBackIn(plan: Plan, today: IsoDate, waiting: readonly string[] = []): Proposal {
  checkedInput(plan);
  const from = isoDate(today, 'today');
  const kind = plan.request.kind;
  if (kind === 'runWalk' || kind === 'recovery') {
    throw new InvalidRequestError('plan', 'only a race or base plan can ease back in');
  }
  const days = daysOff(plan, from);
  if (days < MISSED_MIN_DAYS_OFF) {
    throw new InvalidRequestError('plan', `needs at least ${MISSED_MIN_DAYS_OFF} days off`);
  }
  const record = {
    kind: 'realign',
    from,
    daysOff: Math.min(days, REALIGN_MAX_DAYS_OFF),
  } as const;
  const done = doneDays(plan, waiting);
  const proposal = checkedProposal(plan, {
    ...applyRealign(plan, record, (date) => !done.has(date)),
    adjustments: [...(plan.adjustments ?? []), record],
  });
  if (plan.request.kind !== 'race' || !late(plan, record, days)) return proposal;
  const goal = plan.request.race.goalTimeS !== undefined;
  return {
    ...proposal,
    warnings: [...proposal.warnings, { code: 'REALIGN_LATE', params: { daysOff: days, goal } }],
  };
}

// Missed runs in the window, oldest first; below the count, a fully missed week that ended in the
// window, with no run done since it started, sets it off and its runs join them
function missedRuns(plan: Plan, today: IsoDate): { runs: Session[]; fullWeek: boolean } {
  const done = new Set((plan.log ?? []).filter((l) => l.status === 'done').map((l) => l.sessionId));
  const missed = (s: Session) => s.kind === 'run' && s.date < today && !done.has(s.id);
  const from = addDays(today, -MISSED_WINDOW_DAYS);
  const back = lastDone(plan);
  const inWindow = plan.weeks.flatMap((w) => w.sessions).filter((s) => missed(s) && s.date >= from);
  const week = plan.weeks
    .filter((w) => {
      const end = addDays(mondayOf(w.startDate), 6);
      return from <= end && end < today && w.startDate > back;
    })
    .map((w) => w.sessions.filter((s) => s.kind === 'run'))
    .find((runs) => runs.length > 0 && runs.every(missed));
  if (inWindow.length >= MISSED_MIN_RUNS || !week) return { runs: inWindow, fullWeek: false };
  const runs = [...new Set([...week, ...inWindow])].sort((a, b) => a.date.localeCompare(b.date));
  return { runs, fullWeek: true };
}

export function missedSuggestion(plan: Plan, today: IsoDate): MissedSuggestion | undefined {
  checkedInput(plan);
  const day = isoDate(today, 'today');
  const kind = plan.request.kind;
  if (kind !== 'race' && kind !== 'base') return undefined;
  const { runs, fullWeek } = missedRuns(plan, day);
  const since = runs[0]?.date;
  if (since === undefined || (runs.length < MISSED_MIN_RUNS && !fullWeek)) return undefined;
  const days = daysOff(plan, day);
  if (days < MISSED_MIN_DAYS_OFF) return undefined;
  if (adjusted(plan, [day])) return undefined;
  if (skipSuggestion(plan, day)) return undefined;
  const dismissed = plan.missedDismissed;
  if (dismissed && !runs.some((s) => s.date > dismissed.date)) return undefined;
  let proposal: Proposal;
  try {
    proposal = easeBackIn(plan, day);
  } catch (e) {
    if (e instanceof InvalidRequestError) return undefined;
    throw e;
  }
  if (proposal.diff.days.length === 0) return undefined;
  return {
    missed: runs.length,
    since,
    fullWeek,
    daysOff: days,
    late: proposal.warnings.some((w) => w.code === 'REALIGN_LATE'),
  };
}

export function dismissMissedSuggestion(plan: Plan, today: IsoDate): Plan {
  if (!missedSuggestion(plan, today)) {
    throw new InvalidRequestError('plan', 'has no missed-run suggestion to dismiss');
  }
  const newest = missedRuns(plan, today).runs.at(-1);
  if (!newest) throw new EngineError('a missed-run suggestion has no missed run');
  return { ...plan, missedDismissed: { date: newest.date } };
}
