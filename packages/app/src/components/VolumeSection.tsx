import { useMemo } from 'react';
import type { FC } from 'react';
import { periodVolume, shiftPeriod } from '@openrun/engine';
import type { IsoDate, VolumePeriod, VolumeRun } from '@openrun/engine';
import {
  bucketLabel,
  formatHours,
  formatVolume,
  periodTitle,
  volumeLabel,
} from '../lib/progressText';
import { useUnit } from '../lib/unit';

export interface ProgressView {
  readonly period: VolumePeriod;
  readonly anchor: IsoDate;
}

const PERIODS: readonly { period: VolumePeriod; label: string; name: string }[] = [
  { period: 'week', label: 'W', name: 'Week' },
  { period: 'month', label: 'M', name: 'Month' },
  { period: 'year', label: 'Y', name: 'Year' },
  { period: 'all', label: 'All', name: 'All time' },
];

const CHART_HEIGHT = 100;

interface Props {
  runs: readonly VolumeRun[];
  view: ProgressView;
  today: IsoDate;
  onView: (view: ProgressView) => void;
}

export const VolumeSection: FC<Props> = ({ runs, view, today, onView }) => {
  const unit = useUnit();
  const { period, anchor } = view;
  const volume = useMemo(
    () => periodVolume(runs, period, anchor, today),
    [runs, period, anchor, today],
  );
  const contains = (date: IsoDate) => date >= volume.start && date <= volume.end;
  const firstRun = useMemo(
    () =>
      runs.reduce<IsoDate | undefined>(
        (first, r) => (first === undefined || r.date < first ? r.date : first),
        undefined,
      ),
    [runs],
  );
  const canGoBack = firstRun !== undefined && !contains(firstRun);
  const canGoForward = !contains(today);
  const max = Math.max(...volume.buckets.map((b) => b.distanceM));
  const columns = { gridTemplateColumns: `repeat(${volume.buckets.length}, minmax(0, 1fr))` };
  const gap = volume.buckets.length > 7 ? 6 : 10;

  return (
    <section className="volume">
      <div className="volume-switch" role="group" aria-label="Period">
        {PERIODS.map((p) => (
          <button
            key={p.period}
            type="button"
            aria-label={p.name}
            aria-pressed={p.period === period}
            onClick={() => onView({ period: p.period, anchor })}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="volume-stepper">
        {period === 'all' ? null : (
          <button
            type="button"
            className="volume-step"
            aria-label="Previous period"
            disabled={!canGoBack}
            onClick={() => onView({ period, anchor: shiftPeriod(period, anchor, -1) })}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="1.75" />
            </svg>
          </button>
        )}
        <span className="volume-title" aria-live="polite">
          {periodTitle(period, volume)}
        </span>
        {period === 'all' ? null : (
          <button
            type="button"
            className="volume-step"
            aria-label="Next period"
            disabled={!canGoForward}
            onClick={() => onView({ period, anchor: shiftPeriod(period, anchor, 1) })}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="1.75" />
            </svg>
          </button>
        )}
      </div>
      <div className="volume-stats">
        <div className="volume-stat">
          <div className="volume-stat-label">Distance</div>
          <div className="volume-stat-value">
            {formatVolume(volume.distanceM, unit)}
            <span className="volume-unit"> {unit}</span>
          </div>
        </div>
        <div className="volume-stat">
          <div className="volume-stat-label">Time</div>
          <div className="volume-stat-value">
            {formatHours(volume.movingS)}
            <span className="volume-unit"> h</span>
          </div>
        </div>
        <div className="volume-stat">
          <div className="volume-stat-label">Runs</div>
          <div className="volume-stat-value">{volume.runs}</div>
        </div>
      </div>
      <div className="volume-chart-wrap">
        <div
          className="volume-chart"
          role="img"
          aria-label={volumeLabel(period, volume, unit)}
          style={{ ...columns, gap }}
        >
          {volume.buckets.map((b) => (
            <div key={b.start} className="volume-column">
              {period !== 'year' && !b.future && b.distanceM > 0 ? (
                <span className="volume-value">{formatVolume(b.distanceM, unit)}</span>
              ) : null}
              {b.future ? null : (
                <div
                  className="volume-bar"
                  data-bar={b.start}
                  style={{
                    height:
                      b.distanceM > 0
                        ? Math.max(3, Math.round((b.distanceM / max) * CHART_HEIGHT))
                        : 0,
                  }}
                />
              )}
            </div>
          ))}
        </div>
        <div className="volume-labels" style={{ ...columns, gap }} aria-hidden="true">
          {volume.buckets.map((b) => (
            <span key={b.start}>{bucketLabel(period, b)}</span>
          ))}
        </div>
      </div>
    </section>
  );
};
