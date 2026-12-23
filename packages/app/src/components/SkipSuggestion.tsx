import { useState } from 'react';
import type { FC } from 'react';
import { skipSuggestion } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import { findSession } from '../lib/dates';
import type { DismissArgs, Propose } from '../lib/planStore';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { AwaySheet } from './AwaySheet';
import { EaseSheet } from './EaseSheet';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

export const SkipSuggestion: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onDismiss: (args: DismissArgs) => void;
}> = ({ plan, today, propose, onDismiss }) => {
  const unit = useUnit();
  const { adjust, shared } = useText();
  const words = adjust.suggestion.skip;
  const [open, setOpen] = useState(false);
  const suggestion = skipSuggestion(plan, today);
  const session = suggestion && findSession(plan, suggestion.sessionId);
  if (!suggestion || !session) return null;
  const close = () => setOpen(false);
  return (
    <>
      <Notice
        label={words.title}
        text={
          <>
            <p>{words.summary(session, suggestion.reason, today, unit)}</p>
            <p>{words.question[suggestion.kind]}</p>
          </>
        }
      >
        <Button onClick={() => setOpen(true)}>{words.action[suggestion.kind]}</Button>
        <Button kind="quiet" onClick={() => onDismiss({ kind: 'skip' })}>
          {shared.notNow}
        </Button>
      </Notice>
      {open && suggestion.kind === 'away' && (
        <AwaySheet
          plan={plan}
          today={today}
          initial={suggestion.trip}
          propose={propose}
          onClose={close}
        />
      )}
      {open && suggestion.kind === 'easing' && (
        <EaseSheet today={today} initial={suggestion.window} propose={propose} onClose={close} />
      )}
    </>
  );
};
