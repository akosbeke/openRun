import { InvalidRequestError } from './errors.js';
import { changeStart, checkedInput, checkedProposal, regenerateFrom } from './operations.js';
import { unitOn } from './records.js';
import type { DistanceUnit, IsoDate, Plan, PlanRequest, Proposal } from './types.js';
import { distanceUnit, object } from './validate.js';

export type UnitChange = { readonly from: IsoDate; readonly unit: DistanceUnit };

// A lasting change: the weeks from `from` are planned in the new unit, earlier weeks stay as they
// are
export function changeUnit(plan: Plan, change: UnitChange, today: IsoDate): Proposal {
  checkedInput(plan);
  const fields = object(change, 'change', ['from', 'unit']);
  const from = changeStart(plan, fields.from, today);
  const unit = distanceUnit(fields.unit, 'change.unit');
  if (unit === unitOn(plan, from)) {
    throw new InvalidRequestError('change', 'changes nothing');
  }
  let proposed: Plan;
  try {
    proposed = regenerateFrom(plan, from, { unit });
  } catch (e) {
    if (e instanceof InvalidRequestError && e.field === 'plan.weeks') {
      throw new InvalidRequestError(
        'plan.weeks',
        'a plan with a repeated week cannot change its unit',
      );
    }
    throw e;
  }
  const proposal = checkedProposal(plan, proposed);
  // A plan by time has no distances to re-plan; at most its race is renamed
  if (proposed.profile.planBy === 'time' || proposal.diff.days.length === 0) {
    throw new InvalidRequestError('change', 'changes nothing to the plan');
  }
  return proposal;
}

// Km is stored as an absent unit
export function withUnit(request: PlanRequest, unit: DistanceUnit): PlanRequest {
  if (unit === 'mi') return { ...request, unit };
  return Object.fromEntries(Object.entries(request).filter(([k]) => k !== 'unit')) as PlanRequest;
}

// A plan by time takes the unit as it is, since no run changes; a later result that turns it into
// a plan by distance then sizes its weeks in that unit. Returns the same plan when nothing changes.
export function adoptUnit(plan: Plan, unit: DistanceUnit): Plan {
  if (plan.profile.planBy !== 'time') return plan;
  const { adjustments, ...rest } = plan;
  const records = adjustments?.filter((a) => a.kind !== 'unit') ?? [];
  if (records.length === (adjustments?.length ?? 0) && (plan.request.unit ?? 'km') === unit) {
    return plan;
  }
  return {
    ...rest,
    request: withUnit(plan.request, unit),
    ...(records.length > 0 && { adjustments: records }),
  };
}
