import { useId, useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { chainEnd, chainPart, explain } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, RaceResult } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { AdjustSheet } from '../components/AdjustSheet';
import { History } from '../components/History';
import { PlanOverview } from '../components/PlanOverview';
import { PlanWeeks } from '../components/PlanWeeks';
import type { WeeksHandle } from '../components/PlanWeeks';
import { AwaySheet } from '../components/AwaySheet';
import { DaysSheet } from '../components/DaysSheet';
import { EaseSheet } from '../components/EaseSheet';
import { GoalTimeSheet } from '../components/GoalTimeSheet';
import { RaceTimeSheet } from '../components/RaceTimeSheet';
import { StyleSheet } from '../components/StyleSheet';
import { TuneUpSheet } from '../components/TuneUpSheet';
import type { ArchiveList, ArchivedPlan } from '../lib/archiveStore';
import { followerStart } from '../lib/chain';
import { raceSession, weekOn } from '../lib/dates';
import {
  formatDate,
  formatDateRange,
  formatDistance,
  formatPaceCeiling,
  formatPaceWithUnit,
  formatRaceTime,
} from '../lib/format';
import type { ChainState, HistoryEntry, Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { KIND_NAMES, planName } from '../lib/session';
import { useUnit } from '../lib/unit';

const OUTCOME_NAMES: Record<ArchivedPlan['outcome'], string> = {
  completed: 'Completed',
  abandoned: 'Abandoned',
};

type Chain = Pick<ChainState, 'next' | 'nextError' | 'extendError' | 'lined'>;

const nextErrorLine = (reason: string) => `Your next plan couldn't be built: ${reason}`;

const firstDay = (plan: Plan): IsoDate =>
  plan.weeks.flatMap((w) => w.sessions)[0]?.date ?? plan.request.startDate;

function ReadOnlyHeader({
  plan,
  date,
  title,
  outcome,
  end,
}: {
  plan: Plan;
  date: IsoDate;
  title: string;
  outcome: ArchivedPlan['outcome'] | undefined;
  end: IsoDate | undefined;
}) {
  return (
    <header className="plan-header">
      <div className="plan-title">
        <p className="label">{formatDateRange(firstDay(plan), end ?? chainEnd(plan))}</p>
        <h1 className="title">{title}</h1>
        {outcome && <p className="plan-countdown">{OUTCOME_NAMES[outcome]}</p>}
      </div>
      <div className="plan-actions">
        <BackLink className="plan-plans" href={toHash({ name: 'plan' }, date)} label="Back" />
      </div>
    </header>
  );
}

function Header({
  plan,
  date,
  onNewPlan,
  onAdjust,
}: {
  plan: Plan;
  date: IsoDate;
  onNewPlan: () => void;
  onAdjust: () => void;
}) {
  const unit = useUnit();
  const { request } = plan;
  const plans = (
    <div className="plan-actions">
      <button type="button" className="plan-plans" onClick={onAdjust}>
        Adjust
      </button>
      <button type="button" className="plan-plans" onClick={onNewPlan}>
        New plan
      </button>
      <a className="plan-plans" href={toHash({ name: 'plans' }, date)}>
        Plans
      </a>
    </div>
  );
  if (request.kind !== 'race') {
    return (
      <header className="plan-header">
        <div className="plan-title">
          <p className="label">{plan.openEnded ? 'open-ended' : `${plan.weeks.length} weeks`}</p>
          <h1 className="title">{KIND_NAMES[request.kind]}</h1>
        </div>
        {plans}
      </header>
    );
  }
  const race = raceSession(plan);
  if (!race) throw new Error('Race plan has no race session');
  return (
    <header className="plan-header">
      <div className="plan-title">
        <p className="label">{formatDate(race.date, 'long')}</p>
        <h1 className="title">{planName(request, unit)}</h1>
      </div>
      {plans}
    </header>
  );
}

function thenText({ plan, lined }: NonNullable<Chain['next']>, unit: DistanceUnit): string {
  if (plan.request.kind === 'recovery') {
    const n = plan.weeks.length;
    return `Then: Recovery, ${n} ${n === 1 ? 'week' : 'weeks'}`;
  }
  if (!lined && plan.openEnded) return 'Then: easy running until you pick a goal';
  return `Then: ${planName(plan.request, unit)}, starts ${formatDate(plan.request.startDate, 'short')}`;
}

// A follower that could not be built is explained in Plan details
function ThenRow({ next, date }: { next: Chain['next']; date: IsoDate }) {
  const unit = useUnit();
  if (next === undefined) return null;
  return (
    <a className="plan-then" href={toHash({ name: 'next' }, date)}>
      {thenText(next, unit)}
    </a>
  );
}

function NextPlan({
  plan,
  chain,
  onLineUp,
  onRemoveLined,
}: {
  plan: Plan;
  chain: Chain;
  onLineUp: () => void;
  onRemoveLined: () => void;
}) {
  const unit = useUnit();
  const { next, nextError, extendError, lined } = chain;
  // Behind a race plan the lined-up plan is not built yet; it starts after the recovery
  const start = next?.lined
    ? next.plan.request.startDate
    : (followerStart(plan, next?.plan) ?? lined?.startDate);
  return (
    <div className="plan-next">
      <p className="label">Next plan</p>
      {lined && start && (
        <p className="body">
          {planName(lined, unit)}, starts {formatDate(start, 'short')}
        </p>
      )}
      {nextError !== undefined && <p className="setup-notice">{nextErrorLine(nextError)}</p>}
      {extendError !== undefined && (
        <p className="setup-notice">{`Your plan couldn't be extended: ${extendError}`}</p>
      )}
      <div className="plan-actions">
        {lined ? (
          <>
            <button type="button" className="today-link" onClick={onLineUp}>
              Change
            </button>
            <button type="button" className="today-link" onClick={onRemoveLined}>
              Remove
            </button>
          </>
        ) : (
          <button type="button" className="today-link" onClick={onLineUp}>
            Set up next plan
          </button>
        )}
      </div>
    </div>
  );
}

// Planned distance of the runs logged done, and of all runs
function runDistance(plan: Plan): { doneM: number; plannedM: number } {
  const done = new Set(plan.log?.filter((l) => l.status === 'done').map((l) => l.sessionId));
  let doneM = 0;
  let plannedM = 0;
  for (const s of plan.weeks.flatMap((w) => w.sessions)) {
    if (s.kind !== 'run' || s.estimatedDistanceM === undefined) continue;
    plannedM += s.estimatedDistanceM;
    if (done.has(s.id)) doneM += s.estimatedDistanceM;
  }
  return { doneM, plannedM };
}

function PastPlans({ archive, date }: { archive: ArchiveList; date: IsoDate }) {
  const unit = useUnit();
  const headingId = useId();
  const { entries, dropped, indexReadable } = archive;
  const notice = !indexReadable
    ? "Past plans couldn't be read."
    : dropped > 0
      ? "Some past plans couldn't be read."
      : undefined;
  if (entries.length === 0 && notice === undefined) return null;
  return (
    <section className="plan-history" aria-labelledby={headingId}>
      <h2 id={headingId} className="label">
        Past plans
      </h2>
      {notice !== undefined && (
        <p role="status" className="setup-notice">
          {notice}
        </p>
      )}
      <ul>
        {entries.map(({ id, plan, outcome, raceResult, end }) => {
          const { doneM, plannedM } = runDistance(plan);
          const meta = [
            formatDateRange(firstDay(plan), end ?? chainEnd(plan)),
            OUTCOME_NAMES[outcome],
            // A plan timed by minutes plans no distance
            ...(plannedM > 0
              ? [`${formatDistance(doneM, unit)} of ${formatDistance(plannedM, unit)}`]
              : []),
            ...(raceResult ? [`Race ${formatRaceTime(raceResult.timeS)}`] : []),
          ];
          return (
            <li key={id}>
              <a className="past-row" href={toHash({ name: 'past', id }, date)}>
                <span>{planName(plan.request, unit)}</span>
                <span className="past-meta">{meta.join(' · ')}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Details({ plan, children }: { plan: Plan; children?: ReactNode }) {
  const unit = useUnit();
  const headingId = useId();
  const { vdot, vdotEstimated, paces, hrZones } = plan.profile;
  const pace = (sPerKm: number) => formatPaceWithUnit(sPerKm, unit);
  const paceRows = paces && [
    ['Easy', formatPaceCeiling(paces.easyCeiling, unit)],
    ['Marathon', pace(paces.marathon)],
    ['Threshold', pace(paces.threshold)],
    ['Interval', pace(paces.interval)],
    ['Repetition', pace(paces.repetition)],
  ];
  return (
    <section className="plan-details" aria-labelledby={headingId}>
      <h2 id={headingId} className="label">
        Plan details
      </h2>
      <p className="body">
        {vdot === undefined
          ? 'Paces by effort'
          : `VDOT ${vdot.toFixed(1)}${vdotEstimated ? ' (estimated)' : ''}`}
      </p>
      {paceRows && (
        <table className="plan-table">
          <caption className="label">Pace zones</caption>
          <tbody>
            {paceRows.map(([name, value]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {hrZones && (
        <table className="plan-table">
          <caption className="label">Heart rate zones</caption>
          <tbody>
            {hrZones.map((zone, i) => (
              <tr key={i}>
                <th scope="row">Zone {i + 1}</th>
                <td>
                  {zone.min}–{zone.max} bpm
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {plan.warnings.length > 0 && (
        <div className="plan-warnings">
          <p className="label">Warnings</p>
          <ul>
            {plan.warnings.map((w, i) => (
              <li key={i} className="body">
                {explain(w, unit)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </section>
  );
}

type Editable = {
  history: readonly HistoryEntry[];
  onNewPlan: () => void;
  onUndo: (id: string) => void;
  pendingIds: readonly string[];
  goalResult?: RaceResult | undefined;
  propose: Propose;
  chain: Chain;
  archive: ArchiveList;
  onLineUp: () => void;
  onRemoveLined: () => void;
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
    end?: IsoDate;
    archivedOn?: IsoDate;
    goalResult?: RaceResult;
  };
};

export const PlanScreen: FC<
  { plan: Plan; date: IsoDate; today: IsoDate } & (Editable | ReadOnly)
> = (props) => {
  const { plan, date, today, readOnly } = props;
  const [sheet, setSheet] = useState<
    'adjust' | 'raceTime' | 'away' | 'ease' | 'tuneUp' | 'days' | 'style' | 'goal'
  >();
  const close = () => setSheet(undefined);
  const weeks = useRef<WeeksHandle>(null);
  const showWeek = (index: number) => weeks.current?.show(index);
  if (readOnly) {
    const { id: planId, end, archivedOn, goalResult } = readOnly;
    return (
      <div className="plan">
        <ReadOnlyHeader
          plan={plan}
          date={date}
          title={readOnly.title}
          outcome={readOnly.outcome}
          end={end}
        />
        <PlanOverview
          plan={plan}
          shown={plan}
          current={archivedOn === undefined ? weekOn(plan, today)?.index : undefined}
          onWeek={showWeek}
        />
        <PlanWeeks
          ref={weeks}
          plan={plan}
          ctx={{
            plan,
            today: archivedOn !== undefined && archivedOn < today ? archivedOn : today,
            pendingIds: [],
            goalResult,
          }}
          href={(id) => toHash({ name: 'pastWorkout', plan: planId, id }, date)}
          until={end}
          readOnly
        />
        <Details plan={plan} />
      </div>
    );
  }
  const {
    history,
    onNewPlan,
    onUndo,
    pendingIds,
    goalResult,
    propose,
    chain,
    archive,
    onLineUp,
    onRemoveLined,
  } = props;
  // An open-ended base ends where its follower takes over; a follower that takes over before the
  // base starts is switched to on the next advance
  const next = chain.next?.plan;
  const shown = chainPart(plan, next) ?? plan;
  const end = chainEnd(plan, next);
  return (
    <div className="plan">
      <Header plan={plan} date={date} onNewPlan={onNewPlan} onAdjust={() => setSheet('adjust')} />
      <PlanOverview
        plan={plan}
        shown={shown}
        current={today > end ? undefined : weekOn(shown, today)?.index}
        today={today}
        fitnessHref={toHash({ name: 'insights' }, date)}
        onWeek={showWeek}
      />
      <PlanWeeks
        ref={weeks}
        plan={shown}
        ctx={{ plan: shown, today, pendingIds, goalResult }}
        href={(id) => toHash({ name: 'workout', id }, date)}
        until={shown === plan ? undefined : end}
      />
      <ThenRow next={chain.next} date={date} />
      <History history={history} onUndo={onUndo} />
      <Details plan={plan}>
        <NextPlan plan={plan} chain={chain} onLineUp={onLineUp} onRemoveLined={onRemoveLined} />
      </Details>
      <PastPlans archive={archive} date={date} />
      {sheet === 'adjust' && (
        <AdjustSheet
          plan={plan}
          onClose={close}
          onRaceTime={() => setSheet('raceTime')}
          onAway={() => setSheet('away')}
          onEase={() => setSheet('ease')}
          onTuneUp={() => setSheet('tuneUp')}
          onDays={() => setSheet('days')}
          onStyle={() => setSheet('style')}
          onGoal={() => setSheet('goal')}
        />
      )}
      {sheet === 'away' && (
        <AwaySheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          onClose={close}
        />
      )}
      {sheet === 'ease' && (
        <EaseSheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          onClose={close}
        />
      )}
      {sheet === 'tuneUp' && (
        <TuneUpSheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          onClose={close}
        />
      )}
      {sheet === 'days' && (
        <DaysSheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          onClose={close}
        />
      )}
      {sheet === 'style' && (
        <StyleSheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          onClose={close}
        />
      )}
      {sheet === 'goal' && <GoalTimeSheet plan={plan} propose={propose} onClose={close} />}
      {sheet === 'raceTime' && (
        <RaceTimeSheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          onClose={close}
        />
      )}
    </div>
  );
};
