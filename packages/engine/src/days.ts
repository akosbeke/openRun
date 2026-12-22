import { InvalidRequestError } from './errors.js';
import { changeStart, checkedInput, checkedProposal, regenerateLasting } from './operations.js';
import { checkRunDays, runDaysOn, sameRunDays } from './records.js';
import type { IsoDate, Plan, Proposal, RunDays } from './types.js';
import { object } from './validate.js';

export type DaysChange = { readonly from: IsoDate; readonly days: RunDays };

// A lasting change: the weeks from `from` run on the new days, earlier weeks stay as they are
export function changeDays(
  plan: Plan,
  change: DaysChange,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  const fields = object(change, 'change', ['from', 'days']);
  const from = changeStart(plan, fields.from, today, waiting);
  const days = checkRunDays(fields.days, plan.request.kind, 'change.days');
  if (sameRunDays(days, runDaysOn(plan, from))) {
    throw new InvalidRequestError('change', 'changes nothing', { code: 'changes-nothing' });
  }
  const proposed = regenerateLasting(plan, from, { days }, 'days');
  return checkedProposal(plan, proposed);
}
