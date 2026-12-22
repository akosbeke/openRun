import { InvalidRequestError } from './errors.js';
import { checkedInput, checkedProposal } from './operations.js';
import { checkedGoalTimeS } from './validate.js';
import { distanceMetres } from './vdot.js';
import type { Plan, Proposal, Session, Week } from './types.js';

const without = <T extends object>(o: T): Omit<T, 'goalTimeS'> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'goalTimeS')) as Omit<T, 'goalTimeS'>;

export function setGoalTime(plan: Plan, goalTimeS: number | undefined): Proposal {
  checkedInput(plan);
  const { request } = plan;
  if (request.kind !== 'race') {
    throw new InvalidRequestError('plan', 'only a plan with a goal race can hold a goal time', {
      code: 'no-goal-race',
      params: { for: 'goalTime' },
    });
  }
  const { race } = request;
  const current = race.goalTimeS;
  if (goalTimeS === undefined) {
    if (current === undefined) {
      throw new InvalidRequestError('goalTimeS', 'has no goal time to clear', {
        code: 'no-goal-time',
      });
    }
  } else {
    checkedGoalTimeS(goalTimeS, distanceMetres(race.distance), 'goalTimeS');
  }
  const goal = goalTimeS === undefined ? {} : { goalTimeS };
  const weeks = plan.weeks.map((w): Week => ({
    ...w,
    sessions: w.sessions.map((s): Session => {
      if (s.kind !== 'race') return s;
      return { ...without(s), ...goal };
    }),
  }));
  return checkedProposal(plan, {
    ...plan,
    request: { ...request, race: { ...without(race), ...goal } },
    weeks,
  });
}
