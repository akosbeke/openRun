import type { FC } from 'react';
import { raceEstimates } from '@openrun/engine';
import type { FitnessEntry, IsoDate } from '@openrun/engine';
import { formatRaceTime } from '../lib/format';
import { tenKChange, trendLabel, trendPath, trendPoints } from '../lib/fitnessTrend';
import { toHash } from '../lib/route';
import { Figures } from './ui/Figures';
import { Panel } from './ui/Panel';

const LABELS = ['5K', '10K', 'Half', 'Marathon'] as const;

export const RaceEstimates: FC<{ entry: FitnessEntry }> = ({ entry }) => (
  <Figures
    columns={2}
    figures={raceEstimates(entry.vdot).map((e, i) => {
      const label = LABELS[i];
      if (label === undefined) throw new Error(`No label for race estimate ${i}`);
      return { label, value: formatRaceTime(e.timeS) };
    })}
  />
);

const WIDTH = 94;
const HEIGHT = 22;

function Sparkline({ log, today }: { log: readonly FitnessEntry[]; today: IsoDate }) {
  const points = trendPoints(log, today, WIDTH, HEIGHT);
  return (
    <svg
      className="trend-spark"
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
    <Panel
      title="If you raced today"
      label="If you raced today"
      href={toHash({ name: 'fitness' }, date)}
    >
      <RaceEstimates entry={last} />
      <div className="trend">
        <Sparkline log={log} today={today} />
        {change && <span className="trend-change">{change}</span>}
      </div>
    </Panel>
  );
};
