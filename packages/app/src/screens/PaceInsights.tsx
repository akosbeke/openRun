import { useState } from 'react';
import type { FC } from 'react';
import { paceCheck } from '@openrun/engine';
import type { IsoDate, PaceCheck, PaceSession, Plan } from '@openrun/engine';
import { PaceChart, hasPaceData } from '../components/PaceChart';
import { formatDate } from '../lib/format';
import { toHash } from '../lib/route';

type Kind = PaceSession['kind'];

const STATUS: Record<Exclude<PaceCheck['status'], 'noData'>, string> = {
  onTarget: 'On target',
  runningFast: 'Running fast',
  struggling: 'Struggling',
};

const TABS: readonly { kind: Kind; name: string }[] = [
  { kind: 'speed', name: 'Speed' },
  { kind: 'long', name: 'Long' },
];

function Sessions({ sessions }: { sessions: readonly PaceSession[] }) {
  const paced = sessions.filter(hasPaceData);
  const outdoor = sessions.filter((s) => !hasPaceData(s));
  if (sessions.length === 0) return <p className="body">None logged yet.</p>;
  return (
    <>
      {paced.length > 0 && (
        <>
          <p className="insights-key">Shaded: target band. Higher is faster.</p>
          <PaceChart sessions={paced} />
        </>
      )}
      {outdoor.length > 0 && (
        <ul className="insights-outdoor">
          {outdoor.map((s) => (
            <li key={s.sessionId} className="body">
              {formatDate(s.date, 'short')} · {s.name} · no pace data until watch import
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Check({ check }: { check: PaceCheck }) {
  const [kind, setKind] = useState<Kind>('speed');
  const since = formatDate(check.sinceDate, 'short');
  return (
    <>
      <p role="status" className="insights-status">
        {check.status === 'noData'
          ? `No paced treadmill runs since ${since}`
          : STATUS[check.status]}
      </p>
      {check.status !== 'noData' && <p className="label">Since {since}</p>}
      <div className="segmented insights-tabs">
        {TABS.map((tab) => (
          <button
            key={tab.kind}
            type="button"
            aria-pressed={kind === tab.kind}
            onClick={() => setKind(tab.kind)}
          >
            {tab.name}
          </button>
        ))}
      </div>
      <Sessions sessions={check.sessions.filter((s) => s.kind === kind)} />
    </>
  );
}

export const PaceInsights: FC<{ plan: Plan; date: IsoDate; today: IsoDate }> = ({
  plan,
  date,
  today,
}) => {
  const check = paceCheck(plan, today);
  return (
    <div className="insights">
      <header className="workout-header">
        <a className="workout-back" href={toHash({ name: 'today' }, date)}>
          Back
        </a>
      </header>
      <h1 className="title">Pace check</h1>
      {check ? (
        <Check check={check} />
      ) : (
        <p className="body">This plan sets paces by effort, so it has no pace check.</p>
      )}
    </div>
  );
};
