import type { FC } from 'react';
import { chainEnd, chainPart } from '@plansays/engine';
import type { DistanceUnit, IsoDate, Plan } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { followerStart } from '@plansays/training';
import { BackLink } from '../components/BackLink';
import { PastPlanRows, Status, hasPastPlans } from '../components/PlanEnd';
import type { Chain } from '../components/PlanEnd';
import { Button } from '../components/ui/Button';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Row } from '../components/ui/Row';
import type { ArchiveList } from '../lib/archiveStore';
import { weekOn } from '../lib/dates';
import { toHash } from '../lib/route';
import { planDates } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

// Such as "Week 6 of 10"; undefined before the plan and after it
function weekText(plan: Plan, today: IsoDate, { plan: { week: words } }: Text): string | undefined {
  const week = weekOn(plan, today);
  const last = plan.weeks.at(-1);
  if (!week || !last) return undefined;
  return plan.openEnded ? words.title(week.index) : words.ofPlan(week.index, last.index);
}

function CurrentPlan({
  plan,
  date,
  today,
  next,
}: {
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  next: Plan | undefined;
}) {
  const unit = useUnit();
  const text = useText();
  const week = weekText(chainPart(plan, next) ?? plan, today, text);
  return (
    <Group label={text.plan.group.now}>
      <Row
        title={text.shared.planName(plan.request, unit)}
        ownWords={plan.request.kind !== 'race'}
        sub={[
          planDates(plan, text, chainEnd(plan, next)),
          ...(week === undefined ? [] : [week]),
        ].join(' · ')}
        href={toHash({ name: 'plan' }, date)}
      />
    </Group>
  );
}

function nextText(
  { plan, lined }: NonNullable<Chain['next']>,
  unit: DistanceUnit,
  text: Text,
): string {
  const words = text.plan.next;
  if (plan.request.kind === 'recovery') return words.recovery(plan.weeks.length);
  if (!lined && plan.openEnded) return words.easyRunning;
  return words.starts(plan.request, plan.request.startDate, unit);
}

function NextPlan({
  plan,
  date,
  chain: { next, nextError, extendError, lined },
  onLineUp,
  onRemoveLined,
}: {
  plan: Plan;
  date: IsoDate;
  chain: Chain;
  onLineUp: (() => void) | undefined;
  onRemoveLined: () => void;
}) {
  const unit = useUnit();
  const text = useText();
  const words = text.plan.next;
  // Behind a race plan the lined-up plan is not built yet; it starts after the recovery
  const waiting = next?.lined ? undefined : lined;
  return (
    <Group label={text.plan.group.next}>
      {next && <Row title={nextText(next, unit, text)} href={toHash({ name: 'next' }, date)} />}
      {waiting && (
        <Row
          title={words.starts(waiting, followerStart(plan, next?.plan) ?? waiting.startDate, unit)}
        />
      )}
      {nextError !== undefined && <Status text={words.notBuilt(nextError, unit)} />}
      {extendError !== undefined && <Status text={words.notExtended(extendError, unit)} />}
      {lined ? (
        <div className="plan-buttons">
          {onLineUp && (
            <Button kind="quiet" onClick={onLineUp}>
              {words.change}
            </Button>
          )}
          <Button kind="quiet" onClick={onRemoveLined}>
            {text.shared.remove}
          </Button>
        </div>
      ) : (
        onLineUp && <Row title={words.setUp} onClick={onLineUp} />
      )}
    </Group>
  );
}

// onNewPlan, onLineUp: none when some stored data could not be read, so no plan is set up
export const YourPlans: FC<{
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  chain: Chain;
  archive: ArchiveList;
  onNewPlan: (() => void) | undefined;
  onLineUp: (() => void) | undefined;
  onRemoveLined: () => void;
}> = ({ plan, date, today, chain, archive, onNewPlan, onLineUp, onRemoveLined }) => {
  const { plan: words, shared } = useText();
  return (
    <div className="plan">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'plan' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.yourPlans}
        ownWords
      />
      <CurrentPlan plan={plan} date={date} today={today} next={chain.next?.plan} />
      <NextPlan
        plan={plan}
        date={date}
        chain={chain}
        onLineUp={onLineUp}
        onRemoveLined={onRemoveLined}
      />
      {hasPastPlans(archive) && (
        <Group label={words.group.past}>
          <PastPlanRows archive={archive} date={date} />
        </Group>
      )}
      {onNewPlan && (
        <Button onClick={onNewPlan}>
          <Icon name="plus" size={20} />
          {words.newPlan}
        </Button>
      )}
    </div>
  );
};
