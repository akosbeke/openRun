import type { FC } from 'react';
import { raceEstimates } from '@openrun/engine';
import type { FitnessEntry, IsoDate } from '@openrun/engine';
import { formatRaceTime } from '../lib/format';
import { tenKChange, trendLabel, trendPath, trendPoints } from '../lib/fitnessTrend';
import { toHash } from '../lib/route';

const LABELS = ['5K', '10K', 'Half', 'Marathon'] as const;

export const RaceEstimates: FC<{ entry: FitnessEntry }> = ({ entry }) => (
  <dl className="fitness-times">
    {raceEstimates(entry.vdot).map((e, i) => (
      <div key={e.distanceM} className="fitness-time">
        <dt className="fitness-time-label">{LABELS[i]}</dt>
        <dd className="fitness-time-value">{formatRaceTime(e.timeS)}</dd>
      </div>
    ))}
  </dl>
);

const WIDTH = 94;
const HEIGHT = 22;

function Sparkline({ log, today }: { log: readonly FitnessEntry[]; today: IsoDate }) {
  const points = trendPoints(log, today, WIDTH, HEIGHT);
  return (
    <svg
      className="fitness-spark"
      width="96"
      height="28"
      viewBox="0 0 96 28"
      role="img"
      aria-label={trendLabel(log)}
    >
      <g transform="translate(1 3)">
        <path d={trendPath(points, WIDTH)} />
        {points.slice(1).map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r="2.5" />
        ))}
      </g>
    </svg>
  );
}

export const FitnessSummary: FC<{
  log: readonly FitnessEntry[];
  date: IsoDate;
  today: IsoDate;
}> = ({ log, date, today }) => {
  const last = log[log.length - 1];
  if (!last) return null;
  const change = tenKChange(log);
  return (
    <section className="fitness-summary">
      <div className="fitness-head">
        <h2 className="fitness-heading">If you raced today</h2>
        <a className="fitness-link" href={toHash({ name: 'fitness' }, date)}>
          Fitness
        </a>
      </div>
      <RaceEstimates entry={last} />
      <div className="fitness-trend">
        <Sparkline log={log} today={today} />
        {change && <span className="fitness-note">{change}</span>}
      </div>
    </section>
  );
};
