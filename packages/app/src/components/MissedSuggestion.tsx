import type { FC } from 'react';
import { missedSuggestion } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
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
  const { adjust, shared } = useText();
  const words = adjust.suggestion.missed;
  const suggestion = missedSuggestion(plan, today, pendingIds);
  if (!suggestion) return null;
  const { since } = suggestion;
  return (
    <Notice
      label={words.title}
      text={
        <>
          <p>{words.summary(suggestion)}</p>
          <p>{words.question}</p>
        </>
      }
    >
      <Button onClick={() => propose({ op: 'easeBackIn', args: {} })}>{words.ease}</Button>
      <Button kind="quiet" onClick={() => goTo(since)}>
        {words.ranThem}
      </Button>
      <Button kind="quiet" onClick={() => onDismiss({ kind: 'missed' })}>
        {shared.notNow}
      </Button>
    </Notice>
  );
};
