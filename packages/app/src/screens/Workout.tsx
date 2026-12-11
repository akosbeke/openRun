import { useId, useState } from 'react';
import type { FC, ReactNode } from 'react';
import type { IsoDate, Plan, RaceSession, RunSession, Session } from '@openrun/engine';
import { RunStats } from '../components/RunStats';
import { StatBlock } from '../components/StatBlock';
import { StepList } from '../components/StepList';
import { StrengthBlock } from '../components/StrengthBlock';
import { WorkoutShape } from '../components/WorkoutShape';
import { findSession } from '../lib/dates';
import { formatDate, formatKm, formatRaceTime } from '../lib/format';
import { toHash } from '../lib/route';
import { headline, purposeText, shapeBars, whyTexts } from '../lib/session';
import type { Mode } from '../lib/session';
import type { Go } from '../useHashRoute';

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

function RunPage({ plan, run }: { plan: Plan; run: RunSession }) {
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
    </Page>
  );
}

function RacePage({ plan, race }: { plan: Plan; race: RaceSession }) {
  const name = plan.request.kind === 'race' ? plan.request.race.name : undefined;
  return (
    <Page session={race}>
      <h1 className="display">{name ?? race.name}</h1>
      <div className="stats">
        <StatBlock label="Distance" value={formatKm(race.distanceM)} />
        <StatBlock label="Target" value={formatRaceTime(race.targetTimeS)} />
      </div>
      <Why texts={allWhy(race)} />
    </Page>
  );
}

export const Workout: FC<{ plan: Plan; date: IsoDate; go: Go; id: string }> = ({
  plan,
  date,
  id,
}) => {
  const session = findSession(plan, id);
  switch (session?.kind) {
    case 'run':
      return <RunPage plan={plan} run={session} />;
    case 'race':
      return <RacePage plan={plan} race={session} />;
    case 'strength': {
      // StrengthBlock already lists the non-purpose reasons
      const purpose = purposeText(session);
      return (
        <Page session={session}>
          <h1 className="display">{headline(session)}</h1>
          <StrengthBlock session={session} />
          <Why texts={purpose ? [purpose] : []} />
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
  }
};
