import type { FC } from 'react';
import type { FitnessEntry, IsoDate } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { BackToActivity } from '../components/BackToActivity';
import { RaceEstimates } from '../components/FitnessSummary';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import {
  tenKChange,
  tenKEstimate,
  trendLabel,
  trendPath,
  trendPoints,
  trendTicks,
} from '../lib/fitnessTrend';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

const PLOT_W = 244;
const PLOT_H = 150;

function Chart({ log, today }: { log: readonly FitnessEntry[]; today: IsoDate }) {
  const first = log[0];
  if (!first) throw new Error('Fitness chart needs a log entry');
  const text = useText();
  const points = trendPoints(log, today, PLOT_W, PLOT_H);
  return (
    <svg
      className="fitness-chart"
      viewBox="0 0 300 190"
      role="img"
      aria-label={trendLabel(log, text)}
    >
      <path className="fitness-chart-axis" d={`M0 ${PLOT_H}H${PLOT_W}`} />
      {trendTicks(log, PLOT_H).map(({ y, timeS }) => (
        <g key={timeS}>
          <path className="fitness-chart-grid" d={`M0 ${y}H${PLOT_W}`} />
          <text className="fitness-chart-text" x={PLOT_W + 6} y={y + 4}>
            {text.format.raceTime(timeS)}
          </text>
        </g>
      ))}
      <path className="fitness-chart-line" d={trendPath(points, PLOT_W)} />
      {points.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="3.5" />
      ))}
      <text className="fitness-chart-text" x="0" y="170">
        {text.format.date(first.date, 'short')}
      </text>
      <text className="fitness-chart-text" x={PLOT_W} y="170" textAnchor="end">
        {text.shared.nearDayTitle.today}
      </text>
      <text className="fitness-chart-text" x="0" y="186">
        {text.progress.fitness.fasterIsHigher}
      </text>
    </svg>
  );
}

export const Fitness: FC<{
  log: readonly FitnessEntry[];
  date: IsoDate;
  today: IsoDate;
  // The stored history was unreadable and was rebuilt from the plans
  rebuilt?: boolean;
}> = ({ log, date, today, rebuilt = false }) => {
  const unit = useUnit();
  const text = useText();
  const { fitness } = text.progress;
  const last = log[log.length - 1];
  const change = tenKChange(log, text);
  return (
    <div className="activity">
      <PageHeader back={<BackToActivity date={date} />} title={text.shared.place.fitness} />
      {last ? (
        <>
          <Panel title={fitness.ifRacedToday} label={fitness.ifRacedToday}>
            <RaceEstimates entry={last} />
            <p className="activity-note">{fitness.note}</p>
          </Panel>
          <Panel title={fitness.estimated} label={fitness.estimated}>
            {change && <p className="activity-note">{unbroken(change)}</p>}
            <Chart log={log} today={today} />
          </Panel>
          <Panel title={fitness.whatChanged} label={fitness.whatChanged}>
            {rebuilt && <p className="activity-note">{fitness.rebuilt}</p>}
            <ul className="rows">
              {[...log].reverse().map((e, i) => (
                <li key={i}>
                  <Row
                    title={fitness.cause(e.cause, { unit, today })}
                    ownWords={e.cause.kind !== 'change'}
                    sub={`${text.format.date(e.date, 'short')} · ${fitness.basis(e.basis, unit)}`}
                    value={tenKEstimate(e, text)}
                  />
                </li>
              ))}
            </ul>
          </Panel>
        </>
      ) : (
        <Panel>
          <p className="activity-text">{fitness.none}</p>
        </Panel>
      )}
    </div>
  );
};
