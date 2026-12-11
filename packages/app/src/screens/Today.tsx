import type { FC } from 'react';
import type {
  IsoDate,
  Plan,
  RaceSession,
  RunSession,
  Session,
  StrengthSession,
} from '@openrun/engine';
import { StatBlock } from '../components/StatBlock';
import { StrengthBlock } from '../components/StrengthBlock';
import { WeekStrip } from '../components/WeekStrip';
import { WorkoutShape } from '../components/WorkoutShape';
import {
  addDays,
  isValidIsoDate,
  nextRunAfter,
  planRange,
  raceSession,
  sessionsOn,
} from '../lib/dates';
import { formatAbout, formatDate, formatKm, formatRaceTime } from '../lib/format';
import { toHash } from '../lib/route';
import { headline, mainPaceText, purposeText, shapeBars, whyTexts } from '../lib/session';
import type { Go } from '../useHashRoute';

const isStrength = (s: Session): s is StrengthSession => s.kind === 'strength';

const withoutPeriod = (text: string) => text.replace(/\.$/, '');

function RunDay({ plan, run, date }: { plan: Plan; run: RunSession; date: IsoDate }) {
  const purpose = purposeText(run);
  const pace = mainPaceText(run);
  return (
    <section className="today-day">
      <div className="today-headline">
        <h1 className="display">{headline(run)}</h1>
        {purpose && <p className="today-purpose">{purpose}</p>}
      </div>
      <WorkoutShape bars={shapeBars(run, plan.profile)} size="hero" />
      <div className="stats">
        {run.estimatedDistanceM !== undefined && (
          <StatBlock label="Distance" value={formatKm(run.estimatedDistanceM)} />
        )}
        <StatBlock label="Time" value={formatAbout(run.estimatedDurationS)} />
        {pace && <StatBlock label="Pace" value={pace} />}
      </div>
      <div className="today-why">
        <p className="label">Why this session</p>
        {whyTexts(run)
          .slice(0, 2)
          .map((text) => (
            <p key={text} className="body">
              {text}
            </p>
          ))}
        <a className="today-link" href={toHash({ name: 'workout', id: run.id }, date)}>
          Full workout
        </a>
      </div>
    </section>
  );
}

function RaceDay({ plan, race, date }: { plan: Plan; race: RaceSession; date: IsoDate }) {
  const name = plan.request.kind === 'race' ? plan.request.race.name : undefined;
  return (
    <section className="today-day">
      <h1 className="display">{name ?? race.name}</h1>
      <div className="stats">
        <StatBlock label="Distance" value={formatKm(race.distanceM)} />
        <StatBlock label="Target" value={formatRaceTime(race.targetTimeS)} />
      </div>
      <a className="today-link" href={toHash({ name: 'workout', id: race.id }, date)}>
        Full details
      </a>
    </section>
  );
}

function RestDay({ plan, date }: { plan: Plan; date: IsoDate }) {
  const next = nextRunAfter(plan, date);
  if (next?.date === addDays(date, 1)) {
    return (
      <section className="today-day">
        <h1 className="display">Rest. Tomorrow: {withoutPeriod(headline(next))}.</h1>
      </section>
    );
  }
  return (
    <section className="today-day">
      <div className="today-headline">
        <h1 className="display">Rest.</h1>
        {next && (
          <p className="today-purpose">
            Next: {formatDate(next.date, 'weekday')} {headline(next)}
          </p>
        )}
      </div>
    </section>
  );
}

function DayContent({ plan, date }: { plan: Plan; date: IsoDate }) {
  const sessions = sessionsOn(plan, date);
  const strength = sessions.filter(isStrength);
  const main = sessions.find((s) => s.kind !== 'strength');
  const firstStrength = strength[0];
  return (
    <>
      {main?.kind === 'run' && <RunDay plan={plan} run={main} date={date} />}
      {main?.kind === 'race' && <RaceDay plan={plan} race={main} date={date} />}
      {!main && firstStrength && <h1 className="display">{headline(firstStrength)}</h1>}
      {!main && !firstStrength && <RestDay plan={plan} date={date} />}
      {strength.map((s) => (
        <StrengthBlock key={s.id} session={s} />
      ))}
    </>
  );
}

export const Today: FC<{ plan: Plan; date: IsoDate; go: Go }> = ({ plan, date, go }) => {
  const { start, end } = planRange(plan);
  const race = raceSession(plan);
  const goTo = (d: IsoDate) => go({ name: 'today' }, d);
  const outside = date < start || date > end;
  return (
    <div className="today">
      <header className="today-header">
        <p className="label">{formatDate(date, 'long')}</p>
        <a className="today-plans" href={toHash({ name: 'plans' }, date)}>
          Plans
        </a>
      </header>
      <div className="datecontrol">
        <button type="button" aria-label="Previous day" onClick={() => goTo(addDays(date, -1))}>
          ‹
        </button>
        <input
          type="date"
          aria-label="Date"
          value={date}
          onChange={(e) => {
            if (isValidIsoDate(e.target.value)) goTo(e.target.value);
          }}
        />
        <button type="button" aria-label="Next day" onClick={() => goTo(addDays(date, 1))}>
          ›
        </button>
        <button type="button" onClick={() => goTo(start)}>
          Plan start
        </button>
        {race && (
          <button type="button" onClick={() => goTo(race.date)}>
            Race day
          </button>
        )}
      </div>
      <WeekStrip plan={plan} date={date} onPick={goTo} />
      {outside ? (
        <section className="today-day">
          <p className="body">
            Outside this plan ({formatDate(start, 'long')} – {formatDate(end, 'long')}).
          </p>
          <button type="button" className="today-link" onClick={() => goTo(start)}>
            Go to plan start
          </button>
        </section>
      ) : (
        <DayContent plan={plan} date={date} />
      )}
    </div>
  );
};
