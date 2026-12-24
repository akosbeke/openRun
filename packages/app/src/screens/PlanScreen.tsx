import { useRef, useState } from 'react';
import type { FC } from 'react';
import { flushSync } from 'react-dom';
import type { ActivityRecord, DistanceUnit, IsoDate, Plan, RaceResult } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { ActivitySheet } from '../components/ActivitySheet';
import { BackLink } from '../components/BackLink';
import { AdjustPanel } from '../components/AdjustPanel';
import { AdjustSheet } from '../components/AdjustSheet';
import { PastPlanRows, PlanDetails, hasPastPlans, plansSummary } from '../components/PlanEnd';
import type { Chain } from '../components/PlanEnd';
import { PlanOverview } from '../components/PlanOverview';
import { PlanWeek } from '../components/PlanWeek';
import { PlanWeeks } from '../components/PlanWeeks';
import type { WeeksHandle } from '../components/PlanWeeks';
import { scrollToWeek } from '../components/WeekPanel';
import { AltitudeSheet } from '../components/AltitudeSheet';
import { AwaySheet } from '../components/AwaySheet';
import { DaysSheet } from '../components/DaysSheet';
import { EaseSheet } from '../components/EaseSheet';
import { GoalTimeSheet } from '../components/GoalTimeSheet';
import { RaceTimeSheet } from '../components/RaceTimeSheet';
import { StyleSheet } from '../components/StyleSheet';
import { TuneUpSheet } from '../components/TuneUpSheet';
import { Button } from '../components/ui/Button';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Row } from '../components/ui/Row';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import type { ArchivedPlan, HistoryEntry, StartTimes } from '@plansays/training';
import type { ArchiveList } from '../lib/archiveStore';
import { defaultWeek, localToday, planPart, raceSession, weekOn } from '../lib/dates';
import { keepWeek, keptWeek } from '../lib/navigation';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { planDates } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

// Such as "Spring 10K, 14 March"
function headerLine(plan: Plan, today: IsoDate, unit: DistanceUnit, text: Text): string {
  const { request } = plan;
  const { header } = text.plan;
  if (request.kind !== 'race') {
    return plan.openEnded
      ? header.openEnded(request, unit)
      : header.weeks(request, plan.weeks.length, unit);
  }
  const race = raceSession(plan);
  if (!race) throw new Error('Race plan has no race session');
  return header.race(request, race.date, today, unit);
}

type Editable = {
  planId: string;
  history: readonly HistoryEntry[];
  // None: some stored data could not be read, so no plan is set up
  onNewPlan: (() => void) | undefined;
  pendingIds: readonly string[];
  goalResult?: RaceResult | undefined;
  startTimes?: StartTimes | undefined;
  propose: Propose;
  chain: Chain;
  readOnly?: undefined;
};

// A past plan, or the follower; id: its archive id, or 'next'; end: the day a past open-ended
// base stopped as its follower took over; archivedOn: the day a past plan ended or was stopped, so
// no later run was missed
type ReadOnly = {
  readOnly: {
    title: string;
    outcome?: ArchivedPlan['outcome'];
    id: string;
    pendingIds: readonly string[];
    end?: IsoDate;
    archivedOn?: IsoDate;
    goalResult?: RaceResult;
  };
};

// onStart: none when whether there is a plan could not be read
export const PlanEmpty: FC<{
  date: IsoDate;
  archive: ArchiveList;
  onStart: (() => void) | undefined;
}> = ({ date, archive, onStart }) => {
  const {
    plan: { none, past },
    shared,
  } = useText();
  return (
    <div className="plan">
      <ScreenHeader title={shared.place.plan} sub={onStart && none.status} />
      {onStart && (
        <section className="effort-panel" aria-label={none.kicker}>
          <div className="hero-kicker">
            {none.kicker}
            <Icon name="plan" />
          </div>
          <div className="hero-text">
            <h2 className="hero-title hero-title-small">{none.title}</h2>
            <p className="hero-sub">{none.onPlan}</p>
          </div>
          <Button onClick={onStart}>{none.start}</Button>
        </section>
      )}
      {hasPastPlans(archive) && (
        <Group label={past.heading}>
          <PastPlanRows archive={archive} date={date} />
        </Group>
      )}
    </div>
  );
};

type Common = {
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  activities: readonly ActivityRecord[];
};

const ReadOnlyPlan: FC<Common & ReadOnly> = ({ plan, date, today, activities, readOnly }) => {
  const text = useText();
  const weeks = useRef<WeeksHandle>(null);
  const { id: planId, title, outcome, pendingIds, end, archivedOn, goalResult } = readOnly;
  return (
    <div className="plan columns">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'plan' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={title}
        ownWords={plan.request.kind !== 'race'}
        sub={[
          planDates(plan, text, end),
          ...(outcome ? [text.plan.past.outcome[outcome]] : []),
        ].join(' · ')}
      />
      <div className="column">
        <PlanOverview
          plan={plan}
          shown={plan}
          current={archivedOn === undefined ? weekOn(plan, today)?.index : undefined}
          onWeek={(index) => {
            if (!weeks.current) throw new Error('The weeks are not on the page');
            weeks.current.show(index);
          }}
        />
        <PlanWeeks
          ref={weeks}
          plan={plan}
          ctx={{
            plan,
            today: archivedOn !== undefined && archivedOn < today ? archivedOn : today,
            pendingIds,
            goalResult,
          }}
          href={(id) => toHash({ name: 'pastWorkout', plan: planId, id }, date)}
          activities={activities}
          until={end}
          readOnly
        />
      </div>
      <div className="column">
        <PlanDetails plan={plan} />
      </div>
    </div>
  );
};

const CurrentPlan: FC<Common & Editable> = ({
  planId,
  plan,
  date,
  today,
  activities,
  history,
  onNewPlan,
  pendingIds,
  goalResult,
  startTimes,
  propose,
  chain,
}) => {
  const unit = useUnit();
  const text = useText();
  const [sheet, setSheet] = useState<
    | 'adjust'
    | 'raceTime'
    | 'away'
    | 'altitude'
    | 'ease'
    | 'tuneUp'
    | 'activity'
    | 'days'
    | 'style'
    | 'goal'
  >();
  const close = () => setSheet(undefined);
  const [picked, setPicked] = useState(keptWeek);
  const { shown, end, until } = planPart(plan, chain.next?.plan);
  const followed = defaultWeek(shown, today);
  const pickedIndex = picked?.planId === planId ? picked.index : undefined;
  const week = shown.weeks.find((w) => w.index === pickedIndex) ?? followed;
  // Back on the week Plan opens on, it follows the day again
  const pick = (index: number) => {
    const next = index === followed.index ? undefined : { planId, index };
    keepWeek(next);
    setPicked(next);
  };
  const race = raceSession(plan);
  const lastChange = history[0];
  const { place } = text.shared;
  const { rows } = text.plan;
  const changeProps = { plan, today, pendingIds, propose, onClose: close };
  return (
    <div className="plan columns">
      <ScreenHeader title={text.shared.place.plan} sub={headerLine(plan, today, unit, text)} />
      <div className="column">
        <PlanOverview
          plan={plan}
          shown={shown}
          current={today > end ? undefined : weekOn(shown, today)?.index}
          today={today}
          shownWeek={week.index}
          onWeek={(index) => {
            flushSync(() => pick(index));
            scrollToWeek(index, 'nearest');
          }}
        />
        <AdjustPanel
          onEase={() => setSheet('ease')}
          onAway={() => setSheet('away')}
          onMore={() => setSheet('adjust')}
        />
      </div>
      <div className="column">
        <PlanWeek
          plan={shown}
          week={week}
          ctx={{ plan: shown, today, pendingIds, goalResult, startTimes }}
          href={(id) => toHash({ name: 'workout', id }, date)}
          activities={activities}
          until={until}
          drag={{ plan, propose }}
          onWeek={pick}
          allWeeks={toHash({ name: 'weeks' }, date)}
        />
        <Group>
          <Row
            title={place.yourPlans}
            ownWords
            sub={plansSummary(chain, unit, text)}
            href={toHash({ name: 'plans' }, date)}
          />
          <Row
            title={place.paces}
            ownWords
            sub={race ? rows.fitness(race.distanceM, race.targetTimeS, unit) : rows.paces}
            href={toHash({ name: 'paces' }, date)}
          />
          {lastChange && (
            <Row
              title={place.changes}
              ownWords
              sub={rows.lastChange(localToday(new Date(lastChange.appliedAt)))}
              href={toHash({ name: 'changes' }, date)}
            />
          )}
        </Group>
        {onNewPlan && (
          <Button kind="quiet" onClick={onNewPlan}>
            <Icon name="plus" size={20} />
            {text.plan.newPlan}
          </Button>
        )}
      </div>
      {sheet === 'adjust' && (
        <AdjustSheet
          plan={plan}
          onClose={close}
          onRaceTime={() => setSheet('raceTime')}
          onAway={() => setSheet('away')}
          onAltitude={() => setSheet('altitude')}
          onEase={() => setSheet('ease')}
          onTuneUp={() => setSheet('tuneUp')}
          onActivity={() => setSheet('activity')}
          onDays={() => setSheet('days')}
          onStyle={() => setSheet('style')}
          onGoal={() => setSheet('goal')}
        />
      )}
      {sheet === 'away' && <AwaySheet {...changeProps} />}
      {sheet === 'altitude' && (
        <AltitudeSheet plan={plan} today={today} propose={propose} onClose={close} />
      )}
      {sheet === 'ease' && <EaseSheet {...changeProps} />}
      {sheet === 'tuneUp' && <TuneUpSheet {...changeProps} />}
      {sheet === 'activity' && <ActivitySheet {...changeProps} until={end} />}
      {sheet === 'days' && <DaysSheet {...changeProps} />}
      {sheet === 'style' && <StyleSheet {...changeProps} />}
      {sheet === 'goal' && <GoalTimeSheet plan={plan} propose={propose} onClose={close} />}
      {sheet === 'raceTime' && <RaceTimeSheet {...changeProps} />}
    </div>
  );
};

export const PlanScreen: FC<Common & (Editable | ReadOnly)> = (props) =>
  props.readOnly ? <ReadOnlyPlan {...props} /> : <CurrentPlan {...props} />;
