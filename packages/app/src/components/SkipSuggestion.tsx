import { useState } from 'react';
import type { FC } from 'react';
import { dismissSkipSuggestion, skipSuggestion } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { findSession } from '../lib/dates';
import { SKIP_WORDS, formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { sessionName } from '../lib/session';
import { useUnit } from '../lib/unit';
import { AwaySheet } from './AwaySheet';
import { EaseSheet } from './EaseSheet';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

export const SkipSuggestion: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  update: (plan: Plan) => void;
}> = ({ plan, today, pendingIds, propose, update }) => {
  const unit = useUnit();
  const [open, setOpen] = useState(false);
  const suggestion = skipSuggestion(plan, today);
  const session = suggestion && findSession(plan, suggestion.sessionId);
  if (!suggestion || !session) return null;
  const close = () => setOpen(false);
  const away = suggestion.kind === 'away';
  return (
    <>
      <Notice
        label="Skipped run"
        text={
          <>
            <p>
              {`Skipped ${session.date === today ? 'today' : formatDate(session.date, 'dayName')}’s ${sessionName(session, plan.request, unit)} · ${SKIP_WORDS[suggestion.reason]}`}
            </p>
            <p>{away ? 'Take a few days off?' : 'Ease off for a few days?'}</p>
          </>
        }
      >
        <Button onClick={() => setOpen(true)}>{away ? 'Take days off' : 'Ease off'}</Button>
        <Button kind="quiet" onClick={() => update(dismissSkipSuggestion(plan, today))}>
          Not now
        </Button>
      </Notice>
      {open && suggestion.kind === 'away' && (
        <AwaySheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          initial={suggestion.trip}
          propose={propose}
          onClose={close}
        />
      )}
      {open && suggestion.kind === 'easing' && (
        <EaseSheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          initial={suggestion.window}
          propose={propose}
          onClose={close}
        />
      )}
    </>
  );
};
