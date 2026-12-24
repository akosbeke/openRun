import type { FC } from 'react';
import type { ActivityRecord, IsoDate, Plan, RaceResult } from '@plansays/engine';
import type { StartTimes } from '@plansays/training';
import { BackLink } from '../components/BackLink';
import type { Chain } from '../components/PlanEnd';
import { PlanWeeks } from '../components/PlanWeeks';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { planPart } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';

export const AllWeeks: FC<{
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  activities: readonly ActivityRecord[];
  pendingIds: readonly string[];
  goalResult?: RaceResult | undefined;
  startTimes?: StartTimes | undefined;
  propose: Propose;
  chain: Chain;
}> = ({ plan, date, today, activities, pendingIds, goalResult, startTimes, propose, chain }) => {
  const text = useText();
  const { shown, until } = planPart(plan, chain.next?.plan);
  return (
    <div className="plan">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'plan' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={text.shared.place.weeks}
        ownWords
        sub={text.plan.allWeeks.sub}
      />
      <PlanWeeks
        plan={shown}
        ctx={{ plan: shown, today, pendingIds, goalResult, startTimes }}
        href={(id) => toHash({ name: 'workout', id }, date)}
        activities={activities}
        until={until}
        drag={{ plan, propose }}
      />
    </div>
  );
};
