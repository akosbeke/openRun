import type { FC } from 'react';
import { STANDARD_DISTANCES, raceEstimates } from '@plansays/engine';
import type { FitnessEntry, IsoDate } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { tenKChange, trendLabel, trendPath, trendPoints } from '../lib/fitnessTrend';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { Figures } from './ui/Figures';
import { Panel } from './ui/Panel';

export const RaceEstimates: FC<{ entry: FitnessEntry }> = ({ entry }) => {
  const { format, shared } = useText();
  return (
    <Figures
      columns={2}
      figures={raceEstimates(entry.vdot).map((e, i) => {
        const distance = STANDARD_DISTANCES[i];
        if (distance === undefined) throw new Error(`No name for race estimate ${i}`);
        return { label: shared.distanceLabel[distance], value: format.raceTimeParts(e.timeS) };
      })}
    />
  );
};

const WIDTH = 94;
const HEIGHT = 22;

function Sparkline({ log, today }: { log: readonly FitnessEntry[]; today: IsoDate }) {
  const text = useText();
  const points = trendPoints(log, today, WIDTH, HEIGHT);
  return (
    <svg
      className="trend-spark"
      width="96"
      height="28"
      viewBox="0 0 96 28"
      role="img"
      aria-label={trendLabel(log, text)}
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
  const text = useText();
  const last = log[log.length - 1];
  if (!last) return null;
  const change = tenKChange(log, text);
  return (
    <Panel
      title={text.progress.fitness.ifRacedToday}
      label={text.progress.fitness.ifRacedToday}
      href={toHash({ name: 'fitness' }, date)}
    >
      <RaceEstimates entry={last} />
      <div className="trend">
        <Sparkline log={log} today={today} />
        {change && <span className="trend-change">{unbroken(change)}</span>}
      </div>
    </Panel>
  );
};
