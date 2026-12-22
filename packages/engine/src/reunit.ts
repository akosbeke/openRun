import { InvalidRequestError } from './errors.js';
import { changeStart, checkedInput, checkedProposal, regenerateLasting } from './operations.js';
import { unitOn } from './records.js';
import type { DistanceUnit, IsoDate, Plan, PlanRequest, Proposal } from './types.js';
import { distanceUnit, object } from './validate.js';

export type UnitChange = { readonly from: IsoDate; readonly unit: DistanceUnit };

// A lasting change: the weeks from `from` are planned in the new unit, earlier weeks stay as they
// are
export function changeUnit(
  plan: Plan,
  change: UnitChange,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  const fields = object(change, 'change', ['from', 'unit']);
  const from = changeStart(plan, fields.from, today, waiting);
  const unit = distanceUnit(fields.unit, 'change.unit');
  const later = plan.weeks.filter((w) => w.startDate >= from);
  if (later.every((w) => unitOn(plan, w.startDate) === unit)) {
    throw new InvalidRequestError('change', 'changes nothing', { code: 'changes-nothing' });
  }
  const proposed = regenerateLasting(plan, from, { unit }, 'unit');
  const proposal = checkedProposal(plan, proposed);
  // A plan by time has no distances to re-plan
  if (proposed.profile.planBy === 'time' || proposal.diff.days.length === 0) {
    throw new InvalidRequestError('change', 'changes nothing to the plan', { code: 'no-effect' });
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
  distanceUnit(unit, 'unit');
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
