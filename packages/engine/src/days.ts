import { InvalidRequestError } from './errors.js';
import { changeStart, checkedInput, checkedProposal, regenerateFrom } from './operations.js';
import { checkRunDays, runDaysOn, sameRunDays } from './records.js';
import type { IsoDate, Plan, Proposal, RunDays } from './types.js';
import { object } from './validate.js';

export type DaysChange = { readonly from: IsoDate; readonly days: RunDays };

// A lasting change: the weeks from `from` run on the new days, earlier weeks stay as they are
export function changeDays(plan: Plan, change: DaysChange, today: IsoDate): Proposal {
  checkedInput(plan);
  const fields = object(change, 'change', ['from', 'days']);
  const from = changeStart(plan, fields.from, today);
  const days = checkRunDays(fields.days, plan.request.kind, 'change.days');
  if (sameRunDays(days, runDaysOn(plan, from))) {
    throw new InvalidRequestError('change', 'changes nothing');
  }
  let proposed: Plan;
  try {
    proposed = regenerateFrom(plan, from, { days });
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field === 'plan.weeks') {
      throw new InvalidRequestError(
        'plan.weeks',
        'a plan with a repeated week cannot change its days',
      );
    }
    throw e;
  }
  return checkedProposal(plan, proposed);
}
