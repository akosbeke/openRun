import { applyRealign, realignReach } from './adjust.js';
import { addDays, daysBetween } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { checkedInput, checkedProposal, isoDate } from './operations.js';
import { MISSED_MIN_DAYS_OFF, REALIGN_LATE_DAYS_OFF, REALIGN_MAX_DAYS_OFF } from './tables.js';
import type { IsoDate, Plan, Proposal } from './types.js';

// Days from the last done run up to and including yesterday; with none, from the plan's start
export function daysOff(plan: Plan, today: IsoDate): number {
  const first = plan.weeks[0]?.startDate;
  if (!first) throw new InvalidRequestError('plan', 'has no weeks');
  const lastDone = (plan.log ?? [])
    .filter((l) => l.status === 'done')
    .reduce((last, l) => (l.date > last ? l.date : last), addDays(first, -1));
  return daysBetween(lastDone, today) - 1;
}

// Race plans warn when the gap is long or the ramp runs into the taper
function late(
  plan: Plan,
  record: { readonly from: IsoDate; readonly daysOff: number },
  days: number,
): boolean {
  if (plan.request.kind !== 'race') return false;
  if (days >= REALIGN_LATE_DAYS_OFF) return true;
  const taper = plan.weeks.find((w) => w.phase === 'taper');
  return taper !== undefined && realignReach(plan, record) >= taper.startDate;
}

export function easeBackIn(plan: Plan, today: IsoDate): Proposal {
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
  const proposal = checkedProposal(plan, {
    ...applyRealign(plan, record),
    adjustments: [...(plan.adjustments ?? []), record],
  });
  return late(plan, record, days)
    ? {
        ...proposal,
        warnings: [...proposal.warnings, { code: 'REALIGN_LATE', params: { daysOff: days } }],
      }
    : proposal;
}
