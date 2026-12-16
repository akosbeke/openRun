import { useId, useState } from 'react';
import type { FC, ReactNode } from 'react';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  RaceResult,
  RaceSession,
  RunSession,
  Session,
  StrengthSession,
  TuneUpSession,
} from '@openrun/engine';
import { logFor, strengthChecklist } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { LogSheet } from '../components/LogSheet';
import { MoveSheet } from '../components/MoveSheet';
import { RaceResultSheet } from '../components/RaceResultSheet';
import { RaceSummary } from '../components/RaceSummary';
import { RaceTimeSheet } from '../components/RaceTimeSheet';
import { RunStats } from '../components/RunStats';
import { StepList } from '../components/StepList';
import { StrengthBlock } from '../components/StrengthBlock';
import { WatchStatus } from '../components/WatchStatus';
import { WorkoutShape } from '../components/WorkoutShape';
import { findSession } from '../lib/dates';
import type { PendingTreadmill } from '../lib/import/importState';
import { formatDate, formatLog, formatRaceTime } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { headline, purposeText, shapeBars, whyTexts } from '../lib/session';
import type { Mode } from '../lib/session';
import { useUnit } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';
import type { Go } from '../useHashRoute';
import { MAIN } from './setup/steps/FitnessStep';

const MODES: { mode: Mode; label: string }[] = [
  { mode: 'outdoor', label: 'Outdoor' },
  { mode: 'treadmill', label: 'Treadmill' },
];

const allWhy = (s: Session, unit: DistanceUnit) =>
  [purposeText(s, unit), ...whyTexts(s, unit)].filter((t) => t !== undefined);

function Why({ texts }: { texts: string[] }) {
  const id = useId();
  if (texts.length === 0) return null;
  return (
    <section className="workout-why" aria-labelledby={id}>
      <h2 id={id} className="label">
        Why this session
      </h2>
      <ul>
        {texts.map((text, i) => (
          <li key={i} className="body">
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}

// A workout of a past plan or of the follower: nothing on it can be changed. back: the plan's page
type ReadOnly = { readOnly?: { back: string } | undefined };

function Page({
  session,
  readOnly,
  children,
}: ReadOnly & { session: Session; children: ReactNode }) {
  return (
    <div className="workout">
      <header className="workout-header">
        <BackLink href={readOnly?.back ?? toHash({ name: 'today' }, session.date)} label="Back" />
        <p className="label">{formatDate(session.date, 'long')}</p>
      </header>
      {children}
    </div>
  );
}

type Update = (plan: Plan) => void;

// indoor holds the ids of the sessions run on a treadmill; pendingTreadmill the treadmill runs
// the watch recorded that wait for their speeds; runIds the stored run records
type Indoor = {
  indoor: readonly string[];
  setTreadmill: (sessionId: string, on: boolean) => void;
  pendingTreadmill: PendingTreadmill[];
  runIds: readonly string[];
};

type Watch = { watch: WatchState; onTurnOn: () => void };

// until: the plan's last day in its chain
type MoveProps = {
  plan: Plan;
  date: IsoDate;
  today: IsoDate;
  until?: IsoDate;
  propose: Propose;
  go: Go;
};

function Move({
  session,
  plan,
  date,
  today,
  until,
  propose,
  go,
}: MoveProps & { session: RunSession | StrengthSession }) {
  const [open, setOpen] = useState(false);
  // A move changes the session id, which would orphan its log
  if (session.date < today || logFor(plan, session.id)) return null;
  return (
    <>
      <button type="button" className="today-link" onClick={() => setOpen(true)}>
        Move to…
      </button>
      {open && (
        <MoveSheet
          plan={plan}
          session={session}
          today={today}
          {...(until !== undefined && { until })}
          propose={propose}
          onMoved={(id) => go({ name: 'workout', id }, date, { replace: true })}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function Log({
  run,
  plan,
  date,
  today,
  mode,
  update,
  pending,
  runIds,
  readOnly,
}: Pick<MoveProps, 'plan' | 'date' | 'today'> & {
  run: RunSession;
  mode: Mode;
  update: Update;
  pending: PendingTreadmill | undefined;
  runIds: readonly string[];
  readOnly: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (today < run.date) return null;
  const log = logFor(plan, run.id);
  const runId = log?.runId;
  return (
    <>
      {log && <p className="body">{formatLog(log)}</p>}
      {runId !== undefined && runIds.includes(runId) && (
        <a className="today-link" href={toHash({ name: 'run', id: runId }, date)}>
          View run
        </a>
      )}
      {!readOnly && (
        <button type="button" className="today-link" onClick={() => setOpen(true)}>
          {log ? 'Edit' : 'Log run'}
        </button>
      )}
      {open && (
        <LogSheet
          plan={plan}
          run={run}
          today={today}
          initialWhere={pending || mode === 'treadmill' ? 'treadmill' : 'outdoors'}
          {...(pending?.effort !== undefined && { initialEffort: pending.effort })}
          {...(pending?.workoutId !== undefined &&
            runIds.includes(pending.workoutId) && { runId: pending.workoutId })}
          onSave={update}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const TIME_TRIAL_M = 5000;

function RunPage({
  run,
  update,
  indoor,
  setTreadmill,
  pendingTreadmill,
  runIds,
  watch,
  onTurnOn,
  readOnly,
  ...move
}: MoveProps & Indoor & Watch & ReadOnly & { run: RunSession; update: Update }) {
  const unit = useUnit();
  const { plan } = move;
  const mode: Mode = indoor.includes(run.id) ? 'treadmill' : 'outdoor';
  const stepsId = useId();
  return (
    <Page session={run} readOnly={readOnly}>
      <WorkoutShape bars={shapeBars(run, plan.profile)} size="hero" />
      <h1 className="display">{headline(run, plan.request, unit)}</h1>
      <RunStats run={run} mode={mode} />
      <section className="workout-steps" aria-labelledby={stepsId}>
        <div className="workout-steps-head">
          <p id={stepsId} className="label">
            Steps
          </p>
          {!readOnly && (
            <div className="segmented" role="group" aria-label="Where you run">
              {MODES.map((m) => (
                <button
                  key={m.mode}
                  type="button"
                  aria-pressed={mode === m.mode}
                  onClick={() => setTreadmill(run.id, m.mode === 'treadmill')}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <StepList session={run} mode={mode} />
      </section>
      {!readOnly && !logFor(plan, run.id) && (
        <WatchStatus state={watch} session={run} today={move.today} onTurnOn={onTurnOn} />
      )}
      <Why texts={allWhy(run, unit)} />
      <Log
        run={run}
        plan={plan}
        date={move.date}
        today={move.today}
        mode={mode}
        update={update}
        pending={pendingTreadmill.find((t) => t.sessionId === run.id)}
        runIds={runIds}
        readOnly={readOnly !== undefined}
      />
      {!readOnly && <Move session={run} {...move} />}
      {!readOnly && run.templateId === 'time-trial-5k' && (
        <AddResult
          distanceM={TIME_TRIAL_M}
          date={run.date}
          source="timeTrial"
          plan={plan}
          today={move.today}
          pendingIds={pendingTreadmill.map((t) => t.sessionId)}
          propose={move.propose}
        />
      )}
    </Page>
  );
}

// The distances Update race time offers
const RESULT_DISTANCES_M = MAIN.map((o) => o.distanceM);

function AddResult({
  distanceM,
  date,
  source,
  plan,
  today,
  pendingIds,
  propose,
}: Pick<MoveProps, 'plan' | 'today' | 'propose'> & {
  pendingIds: readonly string[];
  distanceM: number;
  date: IsoDate;
  source: 'timeTrial' | 'tuneUp';
}) {
  const [open, setOpen] = useState(false);
  if (today < date || !RESULT_DISTANCES_M.includes(distanceM)) return null;
  return (
    <>
      <button type="button" className="today-link" onClick={() => setOpen(true)}>
        Add your result
      </button>
      {open && (
        <RaceTimeSheet
          plan={plan}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          initial={{ distanceM, date }}
          source={source}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function GoalResult({
  race,
  today,
  onRaceResult,
  saved,
}: {
  race: RaceSession;
  today: IsoDate;
  onRaceResult: (result: RaceResult) => void;
  saved: RaceResult | undefined;
}) {
  const [open, setOpen] = useState(false);
  if (today < race.date) return null;
  return (
    <>
      {saved ? (
        <>
          <p className="body">Your result: {formatRaceTime(saved.timeS)}</p>
          <button type="button" className="today-link" onClick={() => setOpen(true)}>
            Edit result
          </button>
        </>
      ) : (
        <button type="button" className="today-link" onClick={() => setOpen(true)}>
          Add your result
        </button>
      )}
      {open && (
        <RaceResultSheet
          distanceM={race.distanceM}
          date={race.date}
          {...(saved && { timeS: saved.timeS })}
          onSave={onRaceResult}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// onRaceResult: saves the goal race's result, while that race's plan is current; raceResult: the
// result saved
type OnRaceResult = {
  onRaceResult?: ((result: RaceResult) => void) | undefined;
  raceResult?: RaceResult | undefined;
};

function RacePage({
  race,
  readOnly,
  onRaceResult,
  raceResult,
  ...move
}: Pick<MoveProps, 'plan' | 'today' | 'propose'> &
  ReadOnly &
  OnRaceResult & { race: RaceSession | TuneUpSession; pendingIds: readonly string[] }) {
  const unit = useUnit();
  return (
    <Page session={race} readOnly={readOnly}>
      <RaceSummary plan={move.plan} race={race} today={move.today} />
      <Why texts={allWhy(race, unit)} />
      {!readOnly && race.kind === 'tuneUp' && (
        <AddResult distanceM={race.distanceM} date={race.date} source="tuneUp" {...move} />
      )}
      {!readOnly && race.kind === 'race' && onRaceResult && (
        <GoalResult race={race} today={move.today} onRaceResult={onRaceResult} saved={raceResult} />
      )}
    </Page>
  );
}

export const Workout: FC<
  MoveProps & Indoor & Watch & ReadOnly & OnRaceResult & { id: string; update: Update }
> = ({
  id,
  onRaceResult,
  raceResult,
  update,
  indoor,
  setTreadmill,
  pendingTreadmill,
  runIds,
  watch,
  onTurnOn,
  readOnly,
  ...move
}) => {
  const unit = useUnit();
  const { plan, date } = move;
  const session = findSession(plan, id);
  switch (session?.kind) {
    case 'run':
      return (
        <RunPage
          run={session}
          update={update}
          indoor={indoor}
          setTreadmill={setTreadmill}
          pendingTreadmill={pendingTreadmill}
          runIds={runIds}
          watch={watch}
          onTurnOn={onTurnOn}
          readOnly={readOnly}
          {...move}
        />
      );
    case 'race':
    case 'tuneUp':
      return (
        <RacePage
          race={session}
          plan={plan}
          today={move.today}
          pendingIds={pendingTreadmill.map((t) => t.sessionId)}
          propose={move.propose}
          readOnly={readOnly}
          onRaceResult={onRaceResult}
          raceResult={raceResult}
        />
      );
    case 'strength': {
      // StrengthBlock already lists the non-purpose reasons
      const purpose = purposeText(session, unit);
      return (
        <Page session={session} readOnly={readOnly}>
          <h1 className="display">{headline(session, plan.request, unit)}</h1>
          <StrengthBlock session={session} items={strengthChecklist(plan, session.id)} />
          <Why texts={purpose ? [purpose] : []} />
          {!readOnly && <Move session={session} {...move} />}
        </Page>
      );
    }
    case undefined:
      return (
        <div className="workout">
          {readOnly ? (
            <>
              <p className="body">This session is not in this plan.</p>
              <BackLink className="today-link" href={readOnly.back} label="Back" />
            </>
          ) : (
            <>
              <p className="body">This session is not in the current plan.</p>
              <BackLink
                className="today-link"
                href={toHash({ name: 'today' }, date)}
                label="Today"
              />
            </>
          )}
        </div>
      );
    default: {
      const unknown: never = session;
      throw new Error(`Unknown session kind: ${(unknown as Session).kind}`);
    }
  }
};
