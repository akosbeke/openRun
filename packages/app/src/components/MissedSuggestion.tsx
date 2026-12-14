import type { FC } from 'react';
import { dismissMissedSuggestion, easeBackIn, missedSuggestion } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';

export const MissedSuggestion: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  update: (plan: Plan) => void;
  goTo: (date: IsoDate) => void;
}> = ({ plan, today, propose, update, goTo }) => {
  const suggestion = missedSuggestion(plan, today);
  if (!suggestion) return null;
  const { missed, since, fullWeek } = suggestion;
  return (
    <section className="pace-suggestion">
      <p className="body">
        {fullWeek
          ? 'You’ve missed last week’s runs.'
          : `You’ve missed ${missed} runs since ${formatDate(since, 'weekday')} ${formatDate(since, 'short')}.`}
      </p>
      <p className="body">Ease back in?</p>
      <div className="pace-suggestion-actions">
        <button
          type="button"
          className="pace-suggestion-review"
          onClick={() => propose(easeBackIn(plan, today), 'Ease back in')}
        >
          Ease back in
        </button>
        <button type="button" className="today-link" onClick={() => goTo(since)}>
          I ran them
        </button>
        <button
          type="button"
          className="today-link"
          onClick={() => update(dismissMissedSuggestion(plan, today))}
        >
          Not now
        </button>
      </div>
    </section>
  );
};
