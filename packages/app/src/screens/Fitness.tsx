import type { FC } from 'react';
import type { FitnessEntry, IsoDate } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { RaceEstimates } from '../components/FitnessSummary';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import {
  basisLine,
  causeTitle,
  tenKChange,
  tenKEstimate,
  trendLabel,
  trendPath,
  trendPoints,
  trendTicks,
} from '../lib/fitnessTrend';
import { formatDate, formatRaceTime } from '../lib/format';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';

const PLOT_W = 244;
const PLOT_H = 150;

function Chart({ log, today }: { log: readonly FitnessEntry[]; today: IsoDate }) {
  const first = log[0];
  if (!first) throw new Error('Fitness chart needs a log entry');
  const points = trendPoints(log, today, PLOT_W, PLOT_H);
  return (
    <svg className="fitness-chart" viewBox="0 0 300 190" role="img" aria-label={trendLabel(log)}>
      <path className="fitness-chart-axis" d={`M0 ${PLOT_H}H${PLOT_W}`} />
      {trendTicks(log, PLOT_H).map(({ y, timeS }) => (
        <g key={timeS}>
          <path className="fitness-chart-grid" d={`M0 ${y}H${PLOT_W}`} />
          <text className="fitness-chart-text" x={PLOT_W + 6} y={y + 4}>
            {formatRaceTime(timeS)}
          </text>
        </g>
      ))}
      <path className="fitness-chart-line" d={trendPath(points, PLOT_W)} />
      {points.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="3.5" />
      ))}
      <text className="fitness-chart-text" x="0" y="170">
        {formatDate(first.date, 'short')}
      </text>
      <text className="fitness-chart-text" x={PLOT_W} y="170" textAnchor="end">
        Today
      </text>
      <text className="fitness-chart-key" x="0" y="186">
        Faster is higher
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
  const last = log[log.length - 1];
  const change = tenKChange(log);
  return (
    <div className="activity">
      <PageHeader
        back={
          <BackLink
            className="icon-button"
            href={toHash({ name: 'activity' }, date)}
            label="Activity"
          >
            <Icon name="back" />
          </BackLink>
        }
        title="Fitness"
      />
      {last ? (
        <>
          <Panel title="If you raced today" label="If you raced today">
            <RaceEstimates entry={last} />
            <p className="activity-note">
              From the fitness your plan&apos;s paces use. Effort and weather on the day still
              decide the real time.
            </p>
          </Panel>
          <Panel title="Estimated 10K" label="Estimated 10K">
            {change && <p className="activity-note">{change}</p>}
            <Chart log={log} today={today} />
          </Panel>
          <Panel title="What changed it" label="What changed it">
            {rebuilt && (
              <p className="activity-note">
                Your earlier fitness history couldn&apos;t be read, so it was rebuilt from your
                plans.
              </p>
            )}
            <ul className="rows">
              {[...log].reverse().map((e, i) => (
                <li key={i}>
                  <Row
                    title={causeTitle(e)}
                    sub={`${formatDate(e.date, 'short')} · ${basisLine(e, unit)}`}
                    value={tenKEstimate(e)}
                  />
                </li>
              ))}
            </ul>
          </Panel>
        </>
      ) : (
        <Panel>
          <p className="activity-text">Your fitness shows here once you have a plan with paces.</p>
        </Panel>
      )}
    </div>
  );
};
