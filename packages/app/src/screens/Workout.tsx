import { useId, useState } from 'react';
import type { FC, ReactNode } from 'react';
import type {
  IsoDate,
  Plan,
  RaceSession,
  RunSession,
  Session,
  StrengthSession,
  TuneUpSession,
} from '@openrun/engine';
import { strengthChecklist } from '@openrun/engine';
import { MoveSheet } from '../components/MoveSheet';
import { RaceSummary } from '../components/RaceSummary';
import { RaceTimeSheet } from '../components/RaceTimeSheet';
import { RunStats } from '../components/RunStats';
import { StepList } from '../components/StepList';
import { StrengthBlock } from '../components/StrengthBlock';
import { WorkoutShape } from '../components/WorkoutShape';
import { findSession } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { headline, purposeText, shapeBars, whyTexts } from '../lib/session';
import type { Mode } from '../lib/session';
import type { Go } from '../useHashRoute';
import { MAIN } from './setup/steps/FitnessStep';

const MODES: { mode: Mode; label: string }[] = [
  { mode: 'outdoor', label: 'Outdoor' },
  { mode: 'treadmill', label: 'Treadmill' },
];

const allWhy = (s: Session) => [purposeText(s), ...whyTexts(s)].filter((t) => t !== undefined);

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

function Page({ session, children }: { session: Session; children: ReactNode }) {
  return (
    <div className="workout">
      <header className="workout-header">
        <a className="workout-back" href={toHash({ name: 'today' }, session.date)}>
          Back
        </a>
        <p className="label">{formatDate(session.date, 'long')}</p>
      </header>
      {children}
    </div>
  );
}

type MoveProps = { plan: Plan; date: IsoDate; today: IsoDate; propose: Propose; go: Go };

function Move({
  session,
  plan,
  date,
  today,
  propose,
  go,
}: MoveProps & { session: RunSession | StrengthSession }) {
  const [open, setOpen] = useState(false);
  if (session.date < today) return null;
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
          propose={propose}
          onMoved={(id) => go({ name: 'workout', id }, date)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const TIME_TRIAL_M = 5000;

function RunPage({ run, ...move }: MoveProps & { run: RunSession }) {
  const { plan } = move;
  const [mode, setMode] = useState<Mode>('outdoor');
  const stepsId = useId();
  return (
    <Page session={run}>
      <WorkoutShape bars={shapeBars(run, plan.profile)} size="hero" />
      <h1 className="display">{headline(run)}</h1>
      <RunStats run={run} mode={mode} />
      <section className="workout-steps" aria-labelledby={stepsId}>
        <div className="workout-steps-head">
          <p id={stepsId} className="label">
            Steps
          </p>
          <div className="segmented" role="group" aria-label="Where you run">
            {MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                aria-pressed={mode === m.mode}
                onClick={() => setMode(m.mode)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <StepList session={run} mode={mode} />
      </section>
      <Why texts={allWhy(run)} />
      <Move session={run} {...move} />
      {run.templateId === 'time-trial-5k' && (
        <AddResult
          distanceM={TIME_TRIAL_M}
          date={run.date}
          source="timeTrial"
          plan={plan}
          today={move.today}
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
  propose,
}: Pick<MoveProps, 'plan' | 'today' | 'propose'> & {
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
          propose={propose}
          initial={{ distanceM, date }}
          source={source}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function RacePage({
  race,
  ...move
}: Pick<MoveProps, 'plan' | 'today' | 'propose'> & { race: RaceSession | TuneUpSession }) {
  return (
    <Page session={race}>
      <RaceSummary plan={move.plan} race={race} today={move.today} />
      <Why texts={allWhy(race)} />
      {race.kind === 'tuneUp' && (
        <AddResult distanceM={race.distanceM} date={race.date} source="tuneUp" {...move} />
      )}
    </Page>
  );
}

export const Workout: FC<MoveProps & { id: string }> = ({ id, ...move }) => {
  const { plan, date } = move;
  const session = findSession(plan, id);
  switch (session?.kind) {
    case 'run':
      return <RunPage run={session} {...move} />;
    case 'race':
    case 'tuneUp':
      return <RacePage race={session} plan={plan} today={move.today} propose={move.propose} />;
    case 'strength': {
      // StrengthBlock already lists the non-purpose reasons
      const purpose = purposeText(session);
      return (
        <Page session={session}>
          <h1 className="display">{headline(session)}</h1>
          <StrengthBlock session={session} items={strengthChecklist(plan, session.id)} />
          <Why texts={purpose ? [purpose] : []} />
          <Move session={session} {...move} />
        </Page>
      );
    }
    case undefined:
      return (
        <div className="workout">
          <p className="body">This session is not in the current plan.</p>
          <a className="today-link" href={toHash({ name: 'today' }, date)}>
            Today
          </a>
        </div>
      );
    default: {
      const unknown: never = session;
      throw new Error(`Unknown session kind: ${(unknown as Session).kind}`);
    }
  }
};
