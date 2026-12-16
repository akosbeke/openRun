import type { FC } from 'react';
import {
  InvalidRequestError,
  dismissPaceSuggestion,
  paceCheck,
  recalibrate,
} from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';

const LABEL = 'Update paces from training';

// No card when the suggestion leaves no plan week to recalibrate
function suggested(plan: Plan, today: IsoDate, pendingIds: readonly string[]) {
  const suggestion = paceCheck(plan, today)?.suggestion;
  if (!suggestion) return undefined;
  try {
    const proposal = recalibrate(plan, suggestion.result, today, pendingIds);
    return { suggestion, proposal };
  } catch (e) {
    if (e instanceof InvalidRequestError) return undefined;
    throw e;
  }
}

export const PaceSuggestion: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  date: IsoDate;
  propose: Propose;
  update: (plan: Plan) => void;
}> = ({ plan, today, pendingIds, date, propose, update }) => {
  const found = suggested(plan, today, pendingIds);
  if (!found) return null;
  const { suggestion, proposal } = found;
  const feel = suggestion.direction === 'up' ? 'easier' : 'harder';
  const text = `Your last sessions look ${feel} than planned. Update paces to VDOT ${suggestion.toVdot.toFixed(1)}?`;
  return (
    <section className="pace-suggestion">
      <p className="body">{text}</p>
      <div className="pace-suggestion-actions">
        <button
          type="button"
          className="pace-suggestion-review"
          onClick={() => propose(proposal, LABEL)}
        >
          Review
        </button>
        <button
          type="button"
          className="today-link"
          onClick={() => update(dismissPaceSuggestion(plan, today))}
        >
          Not now
        </button>
        <a className="today-link" href={toHash({ name: 'insights' }, date)}>
          Why
        </a>
      </div>
    </section>
  );
};
