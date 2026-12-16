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
    <section className="pace-suggestion">
      <p className="body">
        {`Skipped ${session.date === today ? 'today' : formatDate(session.date, 'dayName')}’s ${sessionName(session, plan.request, unit)} · ${SKIP_WORDS[suggestion.reason]}`}
      </p>
      <p className="body">{away ? 'Take a few days off?' : 'Ease off for a few days?'}</p>
      <div className="pace-suggestion-actions">
        <button type="button" className="pace-suggestion-review" onClick={() => setOpen(true)}>
          {away ? 'Take days off' : 'Ease off'}
        </button>
        <button
          type="button"
          className="today-link"
          onClick={() => update(dismissSkipSuggestion(plan, today))}
        >
          Not now
        </button>
      </div>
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
    </section>
  );
};
