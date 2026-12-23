import { averagePaceS, isAppleSource } from '@plansays/engine';
import type { IsoDate, RunSummary } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { climbText } from '../lib/format';
import { toHash } from '../lib/route';
import { OWN_WORDS } from '../lib/ownWords';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { WorkoutShape } from './WorkoutShape';

export function RunRow({ run, date }: { run: RunSummary; date: IsoDate }) {
  const unit = useUnit();
  const text = useText();
  const pace = averagePaceS(run, unit);
  const climb = climbText(run.ascentM, unit, text);
  return (
    <li>
      <a className="past-run-row" href={toHash({ name: 'run', id: run.id }, date)}>
        <WorkoutShape bars={run.planned?.shape ?? 'unplanned'} size="row" />
        <span className="past-run-main">
          <span className={`past-run-name ${OWN_WORDS}`}>
            {run.planned ? text.runName(run.planned.nameId) : text.shared.unplannedRun}
          </span>
          <span className="past-run-date">
            {unbroken(
              [
                text.format.date(run.date, 'weekdayShort'),
                ...(isAppleSource(run.source.bundleId) ? [] : [run.source.app]),
                ...(climb === undefined ? [] : [climb]),
              ].join(' · '),
            )}
          </span>
        </span>
        <span className="past-run-stats">
          <span className="past-run-distance">{text.format.runDistance(run.distanceM, unit)}</span>
          <span className="past-run-pace">
            {`${text.format.raceTime(run.movingS)} · ${pace === undefined ? '–' : text.format.unbroken.paceWithUnit(pace, unit)}`}
          </span>
        </span>
      </a>
    </li>
  );
}
