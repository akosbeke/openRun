import type { FC } from 'react';
import { activitySuggestion } from '@plansays/engine';
import type { ActivityRecord, IsoDate, LoadHr, Plan } from '@plansays/engine';
import type { DismissArgs, Propose } from '../lib/planStore';
import { useText } from '../lib/text';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

export const ActivitySuggestion: FC<{
  plan: Plan;
  activities: readonly ActivityRecord[];
  hr: LoadHr;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onDismiss: (args: DismissArgs) => void;
}> = ({ plan, activities, hr, today, pendingIds, propose, onDismiss }) => {
  const { adjust, shared } = useText();
  const words = adjust.suggestion.activity;
  const suggestion = activitySuggestion(plan, activities, hr, today, pendingIds);
  const activity = suggestion && activities.find((a) => a.id === suggestion.activityId);
  if (!suggestion || !activity) return null;
  return (
    <Notice
      label={words.title}
      text={
        <>
          <p>{words.summary(activity, suggestion)}</p>
          <p>{words.question}</p>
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
          {words.shorten}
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
          {words.ease}
        </Button>
      )}
      <Button
        kind="quiet"
        onClick={() => onDismiss({ kind: 'activity', sessionId: suggestion.sessionId })}
      >
        {shared.notNow}
      </Button>
    </Notice>
  );
};
