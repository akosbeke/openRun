import type { FC } from 'react';
import { activitySuggestion } from '@openrun/engine';
import type { ActivityRecord, IsoDate, LoadHr, Plan } from '@openrun/engine';
import { formatHoursMinutes } from '../lib/format';
import type { DismissArgs, Propose } from '../lib/planStore';
import { useText } from '../lib/text';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

const COMPARISON_WORDS = {
  harder: 'harder than',
  aboutAs: 'about as hard as',
  nearly: 'nearly as hard as',
};

const RUN_WORDS = { long: 'long run', quality: 'workout' };

export const ActivitySuggestion: FC<{
  plan: Plan;
  activities: readonly ActivityRecord[];
  hr: LoadHr;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onDismiss: (args: DismissArgs) => void;
}> = ({ plan, activities, hr, today, pendingIds, propose, onDismiss }) => {
  const { activityNoun } = useText();
  const suggestion = activitySuggestion(plan, activities, hr, today, pendingIds);
  const activity = suggestion && activities.find((a) => a.id === suggestion.activityId);
  if (!suggestion || !activity) return null;
  const name = activityNoun(activity.type);
  return (
    <Notice
      label="Big activity"
      text={
        <>
          <p>
            {`Your ${formatHoursMinutes(activity.durationS)} ${name} ${suggestion.when} was ${COMPARISON_WORDS[suggestion.comparison]} your ${RUN_WORDS[suggestion.run]} ${suggestion.runDay}.`}
          </p>
          <p>Go easier on it?</p>
        </>
      }
    >
      {suggestion.canShorten && (
        <Button
          onClick={() =>
            propose(
              { op: 'shortenForActivity', args: { suggestion } },
              { activityType: activity.type },
            )
          }
        >
          Shorten it
        </Button>
      )}
      {suggestion.canEase && (
        <Button
          onClick={() =>
            propose(
              { op: 'easeForActivity', args: { suggestion } },
              { activityType: activity.type },
            )
          }
        >
          Make it easy
        </Button>
      )}
      <Button
        kind="quiet"
        onClick={() => onDismiss({ kind: 'activity', sessionId: suggestion.sessionId })}
      >
        Not now
      </Button>
    </Notice>
  );
};
