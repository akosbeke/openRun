import type { FC } from 'react';
import { InvalidRequestError, paceCheck, recalibrate } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import type { DismissArgs, Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

// No card when the suggestion leaves no plan week to recalibrate
function suggested(plan: Plan, today: IsoDate, pendingIds: readonly string[]) {
  const suggestion = paceCheck(plan, today)?.suggestion;
  if (!suggestion) return undefined;
  try {
    recalibrate(plan, suggestion.result, today, pendingIds);
    return suggestion;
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
  onDismiss: (args: DismissArgs) => void;
}> = ({ plan, today, pendingIds, date, propose, onDismiss }) => {
  const { format, shared } = useText();
  const suggestion = suggested(plan, today, pendingIds);
  if (!suggestion) return null;
  const feel = suggestion.direction === 'up' ? 'easier' : 'harder';
  const text = `Your last sessions look ${feel} than planned. Update paces to VDOT ${format.vdot(suggestion.toVdot)}?`;
  return (
    <Notice label="Pace suggestion" text={text}>
      <Button
        onClick={() =>
          propose(
            { op: 'recalibrate', args: { result: suggestion.result } },
            { note: { kind: 'pacesFromTraining' } },
          )
        }
      >
        Review
      </Button>
      <Button kind="quiet" onClick={() => onDismiss({ kind: 'pace' })}>
        {shared.notNow}
      </Button>
      <Button kind="quiet" href={toHash({ name: 'insights' }, date)}>
        Why
      </Button>
    </Notice>
  );
};
