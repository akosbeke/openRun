import type { FC } from 'react';
import { missedSuggestion } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import type { DismissArgs, Propose } from '../lib/planStore';
import { useText } from '../lib/text';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

export const MissedSuggestion: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onDismiss: (args: DismissArgs) => void;
  goTo: (date: IsoDate) => void;
}> = ({ plan, today, pendingIds, propose, onDismiss, goTo }) => {
  const { format, shared } = useText();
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
              : `You’ve missed ${missed} runs since ${format.date(since, 'weekdayShort')}.`}
          </p>
          <p>Ease back in?</p>
        </>
      }
    >
      <Button onClick={() => propose({ op: 'easeBackIn', args: {} })}>Ease back in</Button>
      <Button kind="quiet" onClick={() => goTo(since)}>
        I ran them
      </Button>
      <Button kind="quiet" onClick={() => onDismiss({ kind: 'missed' })}>
        {shared.notNow}
      </Button>
    </Notice>
  );
};
