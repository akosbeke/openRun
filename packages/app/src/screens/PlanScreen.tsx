import { useState } from 'react';
import type { FC } from 'react';
import { explain } from '@openrun/engine';
import type { IsoDate, Plan, Profile, Session, Week } from '@openrun/engine';
import { AdjustSheet } from '../components/AdjustSheet';
import { History } from '../components/History';
import { PlanTimeline } from '../components/PlanTimeline';
import { AwaySheet } from '../components/AwaySheet';
import { DaysSheet } from '../components/DaysSheet';
import { EaseSheet } from '../components/EaseSheet';
import { GoalTimeSheet } from '../components/GoalTimeSheet';
import { RaceTimeSheet } from '../components/RaceTimeSheet';
import { StyleSheet } from '../components/StyleSheet';
import { TuneUpSheet } from '../components/TuneUpSheet';
import { RaceFigures } from '../components/RaceSummary';
import { WorkoutShape } from '../components/WorkoutShape';
import { addDays, countdown, raceSession, weekEnd, weekOn } from '../lib/dates';
import { formatDate, formatDuration, formatKm, formatPace, formatPaceCeiling } from '../lib/format';
import type { HistoryEntry, Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { KIND_NAMES, PHASE_NAMES, raceTitle, sessionBars, sessionRowText } from '../lib/session';

const ADJUSTMENT_NOTES = {
  away: 'Away',
  easing: 'Easing off',
  tuneUp: 'Tune-up race',
  return: 'Building back',
};

function Header({
  plan,
  date,
  today,
  onNewPlan,
  onAdjust,
}: {
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  onNewPlan: () => void;
  onAdjust: () => void;
}) {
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
    <>
      <header className="plan-header">
        <div className="plan-title">
          <p className="label">{formatDate(race.date, 'long')}</p>
          <h1 className="title">{raceTitle(plan, `${formatKm(race.distanceM)} race`)}</h1>
          <p className="plan-countdown">{countdown(date, race.date)}</p>
        </div>
        {plans}
      </header>
      <div className="stats stats-stacked">
        <RaceFigures
          plan={plan}
          race={race}
          today={today}
          fitnessHref={toHash({ name: 'insights' }, date)}
        />
      </div>
    </>
  );
}

function SessionRow({
  session,
  weekday,
  profile,
  date,
}: {
  session: Session;
  weekday: string;
  profile: Profile;
  date: IsoDate;
}) {
  const { name, size, note } = sessionRowText(session);
  const content = (
    <>
      <span className="plan-weekday">{weekday}</span>
      <span className="plan-shape">
        <WorkoutShape bars={sessionBars(session, profile)} size="row" />
      </span>
      <span className="plan-name">
        {name}
        {note && <span className="plan-note">{note}</span>}
      </span>
      <span className="plan-size">{size}</span>
    </>
  );
  return (
    <a className="plan-row" href={toHash({ name: 'workout', id: session.id }, date)}>
      {content}
    </a>
  );
}

function WeekSection({ week, plan, date }: { week: Week; plan: Plan; date: IsoDate }) {
  const total =
    week.plannedDistanceM !== undefined
      ? formatKm(week.plannedDistanceM)
      : formatDuration(week.plannedDurationS);
  const start = formatDate(week.startDate, 'short');
  const last = weekEnd(week);
  const end = formatDate(last, 'short');
  return (
    <section className="plan-week">
      <h2 id={`week-${week.index}`} className="plan-week-heading">
        Week {week.index} · {start}–{end} · {total} · {PHASE_NAMES[week.phase]}
        {week.isCutback && (
          <>
            {' '}
            <span className="plan-week-note">Cutback week</span>
          </>
        )}
        {week.adjustment && (
          <>
            {' '}
            <span className="plan-week-note">{ADJUSTMENT_NOTES[week.adjustment]}</span>
          </>
        )}
      </h2>
      <ul className="plan-days" aria-label={`Week ${week.index} days`}>
        {Array.from({ length: 7 }, (_, i) => addDays(week.startDate, i))
          .filter((day) => day <= last)
          .map((day) => {
            const weekday = formatDate(day, 'weekday');
            const sessions = week.sessions.filter((s) => s.date === day);
            if (sessions.length === 0) {
              return (
                <li key={day} className="plan-row plan-rest">
                  <span className="plan-weekday">{weekday}</span>
                </li>
              );
            }
            return sessions.map((s, j) => (
              <li key={s.id}>
                <SessionRow
                  session={s}
                  weekday={j === 0 ? weekday : ''}
                  profile={plan.profile}
                  date={date}
                />
              </li>
            ));
          })}
      </ul>
    </section>
  );
}

function Details({ plan }: { plan: Plan }) {
  const { vdot, vdotEstimated, paces, hrZones } = plan.profile;
  const paceRows = paces && [
    ['Easy', formatPaceCeiling(paces.easyCeiling)],
    ['Marathon', `${formatPace(paces.marathon)} /km`],
    ['Threshold', `${formatPace(paces.threshold)} /km`],
    ['Interval', `${formatPace(paces.interval)} /km`],
    ['Repetition', `${formatPace(paces.repetition)} /km`],
  ];
  return (
    <section className="plan-details">
      <h2 className="label">Plan details</h2>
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
                {explain(w)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function scrollToWeek(index: number) {
  const heading = document.getElementById(`week-${index}`);
  if (!heading) throw new Error(`No heading for week ${index}`);
  heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export const PlanScreen: FC<{
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  history: readonly HistoryEntry[];
  onNewPlan: () => void;
  onUndo: (id: string) => void;
  propose: Propose;
}> = ({ plan, date, today, history, onNewPlan, onUndo, propose }) => {
  const [sheet, setSheet] = useState<
    'adjust' | 'raceTime' | 'away' | 'ease' | 'tuneUp' | 'days' | 'style' | 'goal'
  >();
  const close = () => setSheet(undefined);
  return (
    <div className="plan">
      <Header
        plan={plan}
        date={date}
        today={today}
        onNewPlan={onNewPlan}
        onAdjust={() => setSheet('adjust')}
      />
      <PlanTimeline plan={plan} current={weekOn(plan, date)?.index} onWeek={scrollToWeek} />
      {plan.weeks.map((week) => (
        <WeekSection key={week.index} week={week} plan={plan} date={date} />
      ))}
      <History history={history} onUndo={onUndo} />
      <Details plan={plan} />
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
        <AwaySheet plan={plan} today={today} propose={propose} onClose={close} />
      )}
      {sheet === 'ease' && (
        <EaseSheet plan={plan} today={today} propose={propose} onClose={close} />
      )}
      {sheet === 'tuneUp' && (
        <TuneUpSheet plan={plan} today={today} propose={propose} onClose={close} />
      )}
      {sheet === 'days' && (
        <DaysSheet plan={plan} today={today} propose={propose} onClose={close} />
      )}
      {sheet === 'style' && (
        <StyleSheet plan={plan} today={today} propose={propose} onClose={close} />
      )}
      {sheet === 'goal' && <GoalTimeSheet plan={plan} propose={propose} onClose={close} />}
      {sheet === 'raceTime' && (
        <RaceTimeSheet plan={plan} today={today} propose={propose} onClose={close} />
      )}
    </div>
  );
};
