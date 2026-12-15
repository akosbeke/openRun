import type { FC } from 'react';
import type { FitnessEntry, IsoDate } from '@openrun/engine';
import { RaceEstimates } from '../components/FitnessSummary';
import {
  basisLine,
  causeTitle,
  tenKChange,
  tenKEstimate,
  trendLabel,
  trendPath,
  trendPoints,
} from '../lib/fitnessTrend';
import { formatDate } from '../lib/format';
import { toHash } from '../lib/route';

const PLOT_W = 300;
const PLOT_H = 150;
const MIN_LABEL_GAP = 14;

function Chart({ log, today }: { log: readonly FitnessEntry[]; today: IsoDate }) {
  const first = log[0];
  if (!first) throw new Error('Fitness chart needs a log entry');
  const points = trendPoints(log, today, PLOT_W, PLOT_H);
  const rows = log.flatMap((e, i) => {
    const p = points[i];
    return p ? [{ y: p.y, time: tenKEstimate(e) }] : [];
  });
  const top = Math.min(...rows.map((r) => r.y));
  const bottom = Math.max(...rows.map((r) => r.y));
  const keepBottom = bottom - top >= MIN_LABEL_GAP;
  const labelled = rows.filter(
    (r, i) =>
      (r.y === top || (keepBottom && r.y === bottom)) && rows.findIndex((o) => o.y === r.y) === i,
  );
  return (
    <svg
      className="fitness-chart"
      width="350"
      height="190"
      viewBox="0 0 350 190"
      role="img"
      aria-label={trendLabel(log)}
    >
      <path className="fitness-chart-axis" d={`M0 ${PLOT_H}H${PLOT_W}`} />
      {labelled.map(({ y, time }) => (
        <g key={y}>
          <path className="fitness-chart-grid" d={`M0 ${y}H${PLOT_W}`} />
          <text className="fitness-chart-text" x={PLOT_W + 6} y={y + 4}>
            {time}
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
  const last = log[log.length - 1];
  const change = tenKChange(log);
  return (
    <div className="fitness">
      <header className="workout-header">
        <a className="workout-back" href={toHash({ name: 'activity' }, date)}>
          Activity
        </a>
      </header>
      <h1 className="title">Fitness</h1>
      {last ? (
        <>
          <section className="fitness-section">
            <h2 className="fitness-heading">If you raced today</h2>
            <RaceEstimates entry={last} />
            <p className="fitness-note">
              From the fitness your plan&apos;s paces use. Effort and weather on the day still
              decide the real time.
            </p>
          </section>
          <section className="fitness-section">
            <div className="fitness-head">
              <h2 className="fitness-heading">Estimated 10K</h2>
              {change && <span className="fitness-note">{change}</span>}
            </div>
            <Chart log={log} today={today} />
          </section>
          <section className="fitness-section">
            <h2 className="fitness-heading">What changed it</h2>
            {rebuilt && (
              <p className="fitness-note">
                Your earlier fitness history couldn&apos;t be read, so it was rebuilt from your
                plans.
              </p>
            )}
            <table className="fitness-log">
              <tbody>
                {[...log].reverse().map((e, i) => (
                  <tr key={i}>
                    <th scope="row">{formatDate(e.date, 'short')}</th>
                    <td>
                      <span className="fitness-cause">{causeTitle(e)}</span>
                      <span className="fitness-note">{basisLine(e)}</span>
                    </td>
                    <td className="fitness-estimate">{tenKEstimate(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <p className="body">Your fitness shows here once you have a plan with paces.</p>
      )}
    </div>
  );
};
