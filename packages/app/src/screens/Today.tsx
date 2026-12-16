import { useState } from 'react';
import type { FC } from 'react';
import type {
  IsoDate,
  Plan,
  RaceResult,
  RaceSession,
  RunSession,
  Session,
  StrengthSession,
  TuneUpSession,
} from '@openrun/engine';
import { chainEnd, chainPart, logFor, strengthChecklist } from '@openrun/engine';
import { MissedSuggestion } from '../components/MissedSuggestion';
import { PaceSuggestion } from '../components/PaceSuggestion';
import { RaceResultSheet } from '../components/RaceResultSheet';
import { RaceSummary } from '../components/RaceSummary';
import { RunStats } from '../components/RunStats';
import { SkipSuggestion } from '../components/SkipSuggestion';
import { StrengthBlock } from '../components/StrengthBlock';
import { WatchStatus } from '../components/WatchStatus';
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
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { headline, purposeText, shapeBars, whyTexts } from '../lib/session';
import { useUnit } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';
import type { Go } from '../useHashRoute';

const isStrength = (s: Session): s is StrengthSession => s.kind === 'strength';

const withoutPeriod = (text: string) => text.replace(/\.$/, '');

type Watch = { watch: WatchState; onTurnOn: () => void };

function RunDay({
  plan,
  run,
  date,
  today,
  watch,
  onTurnOn,
}: Watch & { plan: Plan; run: RunSession; date: IsoDate; today: IsoDate }) {
  const unit = useUnit();
  const purpose = purposeText(run, unit);
  return (
    <section className="today-day">
      <div className="today-headline">
        <h1 className="display">{headline(run, plan.request, unit)}</h1>
        {purpose && <p className="today-purpose">{purpose}</p>}
      </div>
      <WorkoutShape bars={shapeBars(run, plan.profile)} size="hero" />
      <RunStats run={run} />
      <div className="today-why">
        <p className="label">Why this session</p>
        {whyTexts(run, unit)
          .slice(0, 2)
          .map((text) => (
            <p key={text} className="body">
              {text}
            </p>
          ))}
        <a className="today-link" href={toHash({ name: 'workout', id: run.id }, date)}>
          Full workout
        </a>
        {!logFor(plan, run.id) && (
          <WatchStatus state={watch} session={run} today={today} onTurnOn={onTurnOn} />
        )}
      </div>
    </section>
  );
}

function RaceDay({
  plan,
  race,
  date,
  today,
}: {
  plan: Plan;
  race: RaceSession | TuneUpSession;
  date: IsoDate;
  today: IsoDate;
}) {
  return (
    <section className="today-day">
      <RaceSummary plan={plan} race={race} today={today} />
      <a className="today-link" href={toHash({ name: 'workout', id: race.id }, date)}>
        Full details
      </a>
    </section>
  );
}

function RestDay({ plan, date }: { plan: Plan; date: IsoDate }) {
  const unit = useUnit();
  const next = nextRunAfter(plan, date);
  if (next?.date === addDays(date, 1)) {
    return (
      <section className="today-day">
        <h1 className="display">
          Rest. Tomorrow: {withoutPeriod(headline(next, plan.request, unit))}.
        </h1>
      </section>
    );
  }
  return (
    <section className="today-day">
      <div className="today-headline">
        <h1 className="display">Rest.</h1>
        {next && (
          <p className="today-purpose">
            Next: {formatDate(next.date, 'weekday')} {headline(next, plan.request, unit)}
          </p>
        )}
      </div>
    </section>
  );
}

function DayContent({
  plan,
  date,
  today,
  watch,
  onTurnOn,
}: Watch & { plan: Plan; date: IsoDate; today: IsoDate }) {
  const unit = useUnit();
  const sessions = sessionsOn(plan, date);
  const strength = sessions.filter(isStrength);
  const main = sessions.find((s) => s.kind !== 'strength');
  const firstStrength = strength[0];
  return (
    <>
      {main?.kind === 'run' && (
        <RunDay
          plan={plan}
          run={main}
          date={date}
          today={today}
          watch={watch}
          onTurnOn={onTurnOn}
        />
      )}
      {(main?.kind === 'race' || main?.kind === 'tuneUp') && (
        <RaceDay plan={plan} race={main} date={date} today={today} />
      )}
      {!main && firstStrength && (
        <h1 className="display">{headline(firstStrength, plan.request, unit)}</h1>
      )}
      {!main && !firstStrength && <RestDay plan={plan} date={date} />}
      {strength.map((s) => (
        <div key={s.id} className="today-strength">
          <StrengthBlock session={s} items={strengthChecklist(plan, s.id)} />
          <a className="today-link" href={toHash({ name: 'workout', id: s.id }, date)}>
            Details
          </a>
        </div>
      ))}
    </>
  );
}

type Goal = { onPick: () => void; onDismiss: () => void };
type AddRaceResult = { distanceM: number; date: IsoDate; onSave: (result: RaceResult) => void };

const GOAL_TITLE = 'Pick your next goal';

function GoalCard({ onPick, onDismiss }: Goal) {
  return (
    <section className="pace-suggestion" aria-label={GOAL_TITLE}>
      <p className="body">{GOAL_TITLE}</p>
      <div className="pace-suggestion-actions">
        <button type="button" className="today-link" onClick={onPick}>
          Set up next plan
        </button>
        <button type="button" className="today-link" onClick={onDismiss}>
          Not now
        </button>
      </div>
    </section>
  );
}

const RESULT_TITLE = 'Add your race result';

function RaceResultCard({ distanceM, date, onSave }: AddRaceResult) {
  const [open, setOpen] = useState(false);
  return (
    <section className="pace-suggestion" aria-label={RESULT_TITLE}>
      <button type="button" className="today-link" onClick={() => setOpen(true)}>
        {RESULT_TITLE}
      </button>
      {open && (
        <RaceResultSheet
          distanceM={distanceM}
          date={date}
          onSave={onSave}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}

// next: the plan that follows `plan`; goal: the fallback base asks for a goal; raceResult: the
// recovery asks for the race's result; importSettled: the Health import at launch has ended, so
// the missed runs are not ones it is about to log
export const Today: FC<{
  plan: Plan;
  next?: Plan | undefined;
  date: IsoDate;
  today: IsoDate;
  go: Go;
  pendingIds: readonly string[];
  propose: Propose;
  update: (plan: Plan) => void;
  watch: WatchState;
  onTurnOn: () => void;
  importSettled: boolean;
  importFailedAt?: string;
  goal?: Goal | undefined;
  raceResult?: AddRaceResult | undefined;
}> = ({
  plan,
  next,
  date,
  today,
  go,
  pendingIds,
  propose,
  update,
  watch,
  onTurnOn,
  importSettled,
  importFailedAt,
  goal,
  raceResult,
}) => {
  // An open-ended base shows only the days before its follower takes over; the suggestions still
  // change the whole plan
  const shown = chainPart(plan, next) ?? plan;
  const start = planRange(shown).start;
  const end = shown === plan ? planRange(plan).end : chainEnd(plan, next);
  const race = raceSession(plan);
  const goTo = (d: IsoDate) => go({ name: 'today' }, d);
  const outside = date < start || date > end;
  return (
    <div className="today">
      {importFailedAt !== undefined && (
        <p role="status" className="body">
          Runs couldn't be imported (last tried{' '}
          {new Date(importFailedAt).toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
          })}
          )
        </p>
      )}
      <header className="today-header">
        <p className="label">{formatDate(date, 'long')}</p>
        <div className="today-header-links">
          <a className="today-plans" href={toHash({ name: 'plans' }, date)}>
            Plans
          </a>
          <a
            className="today-settings"
            href={toHash({ name: 'settings' }, date)}
            aria-label="Settings"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden="true"
            >
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
            </svg>
          </a>
        </div>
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
      <WeekStrip ctx={{ plan: shown, today, pendingIds }} date={date} onPick={goTo} />
      <PaceSuggestion
        plan={plan}
        today={today}
        pendingIds={pendingIds}
        date={date}
        propose={propose}
        update={update}
      />
      <SkipSuggestion
        plan={plan}
        today={today}
        pendingIds={pendingIds}
        propose={propose}
        update={update}
      />
      {importSettled && (
        <MissedSuggestion
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          update={update}
          goTo={goTo}
        />
      )}
      {goal && <GoalCard {...goal} />}
      {raceResult && <RaceResultCard {...raceResult} />}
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
        <DayContent plan={shown} date={date} today={today} watch={watch} onTurnOn={onTurnOn} />
      )}
    </div>
  );
};
