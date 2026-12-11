import { weekdayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import {
  WEEKS_MISMATCH,
  checkedInput,
  checkedProposal,
  isoDate,
  lastDay,
  regenerateFrom,
} from './operations.js';
import { checkRunDays, runDaysOn, sameRunDays } from './records.js';
import type { IsoDate, Plan, Proposal, RunDays, Week } from './types.js';
import { object, validateRequest } from './validate.js';

export type DaysChange = { readonly from: IsoDate; readonly days: RunDays };

// A lasting change: the weeks from `from` run on the new days, earlier weeks stay as they are
export function changeDays(plan: Plan, change: DaysChange, today: IsoDate): Proposal {
  checkedInput(plan);
  const fields = object(change, 'change', ['from', 'days']);
  const from = isoDate(fields.from, 'change.from');
  if (weekdayOf(from) !== 'mon') throw new InvalidRequestError('change.from', 'must be a Monday');
  if (from < isoDate(today, 'today')) {
    throw new InvalidRequestError('change.from', 'must be today or later');
  }
  if (from < (plan.weeks[0] as Week).startDate || from > lastDay(plan)) {
    throw new InvalidRequestError('change.from', 'must fall within the plan');
  }
  const days = checkRunDays(fields.days, plan.request.kind, 'change.days');
  if (sameRunDays(days, runDaysOn(plan, from))) {
    throw new InvalidRequestError('change', 'changes nothing');
  }
  let proposed: Plan;
  try {
    proposed = regenerateFrom(plan, from, { days });
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field === 'plan' && e.message === WEEKS_MISMATCH) {
      throw new InvalidRequestError('plan', 'a plan with a repeated week cannot change its days');
    }
    throw e;
  }
  if (proposed.nextPlan) {
    try {
      validateRequest(proposed.nextPlan);
    } catch (e) {
      if (e instanceof InvalidRequestError) {
        throw new InvalidRequestError('change.days', `leaves the next plan invalid: ${e.message}`);
      }
      throw e;
    }
  }
  return checkedProposal(plan, proposed);
}
