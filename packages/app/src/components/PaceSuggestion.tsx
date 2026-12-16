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
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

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
    <Notice label="Pace suggestion" text={text}>
      <Button onClick={() => propose(proposal, LABEL)}>Review</Button>
      <Button kind="quiet" onClick={() => update(dismissPaceSuggestion(plan, today))}>
        Not now
      </Button>
      <Button kind="quiet" href={toHash({ name: 'insights' }, date)}>
        Why
      </Button>
    </Notice>
  );
};
