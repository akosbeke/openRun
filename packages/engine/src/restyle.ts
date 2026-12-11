import { InvalidRequestError } from './errors.js';
import {
  changeStart,
  checkedInput,
  checkedProposal,
  deepEqual,
  regenerateFrom,
} from './operations.js';
import { styleOn } from './records.js';
import type { IsoDate, Plan, Proposal, Style } from './types.js';
import { object, style } from './validate.js';

export type StyleChange = { readonly from: IsoDate; readonly style: Style };

// A lasting change: the weeks from `from` grow and load at the new style, earlier weeks stay as
// they are
export function changeStyle(plan: Plan, change: StyleChange, today: IsoDate): Proposal {
  checkedInput(plan);
  const fields = object(change, 'change', ['from', 'style']);
  const from = changeStart(plan, fields.from, today);
  const next = style(fields.style, 'change.style');
  if (deepEqual(next, styleOn(plan, from))) {
    throw new InvalidRequestError('change', 'changes nothing');
  }
  let proposed: Plan;
  try {
    proposed = regenerateFrom(plan, from, { style: next });
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field === 'plan.weeks') {
      throw new InvalidRequestError(
        'plan.weeks',
        'a plan with a repeated week cannot change its style',
      );
    }
    throw e;
  }
  const proposal = checkedProposal(plan, proposed);
  // Run/walk and recovery weeks neither grow nor carry quality
  if (proposal.diff.days.length === 0) {
    throw new InvalidRequestError('change', 'changes nothing to the plan');
  }
  return proposal;
}
