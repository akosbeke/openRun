import type { FC } from 'react';
import { dismissMissedSuggestion, easeBackIn, missedSuggestion } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

export const MissedSuggestion: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  update: (plan: Plan) => void;
  goTo: (date: IsoDate) => void;
}> = ({ plan, today, pendingIds, propose, update, goTo }) => {
  const suggestion = missedSuggestion(plan, today, pendingIds);
  if (!suggestion) return null;
  const { missed, since, fullWeek } = suggestion;
  return (
    <Notice
      label="Missed runs"
      text={
        <>
          <p>
            {fullWeek
              ? 'You’ve missed a week of runs.'
              : `You’ve missed ${missed} runs since ${formatDate(since, 'weekday')} ${formatDate(since, 'short')}.`}
          </p>
          <p>Ease back in?</p>
        </>
      }
    >
      <Button onClick={() => propose(easeBackIn(plan, today, pendingIds), 'Ease back in')}>
        Ease back in
      </Button>
      <Button kind="quiet" onClick={() => goTo(since)}>
        I ran them
      </Button>
      <Button kind="quiet" onClick={() => update(dismissMissedSuggestion(plan, today, pendingIds))}>
        Not now
      </Button>
    </Notice>
  );
};
