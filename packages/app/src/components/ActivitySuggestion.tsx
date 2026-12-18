import type { FC } from 'react';
import {
  activitySuggestion,
  dismissActivitySuggestion,
  easeSession,
  shortenForActivity,
} from '@openrun/engine';
import type { ActivityRecord, IsoDate, LoadHr, Plan } from '@openrun/engine';
import { findSession } from '../lib/dates';
import { activityName, formatHoursMinutes } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { sessionName } from '../lib/session';
import { useUnit } from '../lib/unit';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

const COMPARISON_WORDS = {
  harder: 'harder than',
  aboutAs: 'about as hard as',
  nearly: 'nearly as hard as',
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export const ActivitySuggestion: FC<{
  plan: Plan;
  activities: readonly ActivityRecord[];
  hr: LoadHr;
  today: IsoDate;
  propose: Propose;
  update: (plan: Plan) => void;
}> = ({ plan, activities, hr, today, propose, update }) => {
  const unit = useUnit();
  const suggestion = activitySuggestion(plan, activities, hr, today);
  const activity = suggestion && activities.find((a) => a.id === suggestion.activityId);
  const run = suggestion && findSession(plan, suggestion.sessionId);
  if (!suggestion || !activity || !run) return null;
  const name = lowerFirst(activityName(activity.type));
  const runWords = `${suggestion.runDay === 'today' ? 'today’s' : 'tomorrow’s'} ${lowerFirst(sessionName(run, plan.request, unit))}`;
  return (
    <Notice
      label="Big activity"
      text={
        <>
          <p>
            {`Your ${formatHoursMinutes(activity.durationS)} ${name} ${suggestion.when} was ${COMPARISON_WORDS[suggestion.comparison]} ${runWords}.`}
          </p>
          <p>Go easier on it?</p>
        </>
      }
    >
      {suggestion.canShorten && (
        <Button
          onClick={() =>
            propose(shortenForActivity(plan, suggestion, today), `Shorten after your ${name}`)
          }
        >
          Shorten it
        </Button>
      )}
      <Button
        onClick={() =>
          propose(easeSession(plan, suggestion.sessionId, today), `Ease after your ${name}`)
        }
      >
        Make it easy
      </Button>
      <Button kind="quiet" onClick={() => update(dismissActivitySuggestion(plan, activity.id))}>
        Not now
      </Button>
    </Notice>
  );
};
