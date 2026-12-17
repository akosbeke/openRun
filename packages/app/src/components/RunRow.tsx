import { averagePaceS, isAppleSource } from '@openrun/engine';
import type { IsoDate, RunSummary } from '@openrun/engine';
import { formatDate, formatPaceWithUnit, formatRaceTime, formatRunDistance } from '../lib/format';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';
import { WorkoutShape } from './WorkoutShape';

export function RunRow({ run, date }: { run: RunSummary; date: IsoDate }) {
  const unit = useUnit();
  const pace = averagePaceS(run, unit);
  return (
    <li>
      <a className="past-run-row" href={toHash({ name: 'run', id: run.id }, date)}>
        <WorkoutShape bars={run.planned?.shape ?? 'unplanned'} size="row" />
        <span className="past-run-main">
          <span className="past-run-name">{run.planned?.sessionName ?? 'Run'}</span>
          <span className="past-run-date">
            {`${formatDate(run.date, 'weekday')} ${formatDate(run.date, 'short')}`}
            {isAppleSource(run.source.bundleId) ? '' : ` · ${run.source.app}`}
          </span>
        </span>
        <span className="past-run-stats">
          <span className="past-run-distance">{formatRunDistance(run.distanceM, unit)}</span>
          <span className="past-run-pace">
            {`${formatRaceTime(run.movingS)} · ${pace === undefined ? '–' : formatPaceWithUnit(pace, unit)}`}
          </span>
        </span>
      </a>
    </li>
  );
}
