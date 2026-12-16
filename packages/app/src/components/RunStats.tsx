import type { RunSession } from '@openrun/engine';
import { formatAbout, formatDistance } from '../lib/format';
import { mainPaceText } from '../lib/session';
import type { Mode } from '../lib/session';
import { useUnit } from '../lib/unit';
import { StatBlock } from './StatBlock';

export function RunStats({ run, mode = 'outdoor' }: { run: RunSession; mode?: Mode }) {
  const unit = useUnit();
  const pace = mainPaceText(run, mode, unit);
  return (
    <div className="stats">
      {run.estimatedDistanceM !== undefined && (
        <StatBlock label="Distance" value={formatDistance(run.estimatedDistanceM, unit)} />
      )}
      <StatBlock label="Time" value={formatAbout(run.estimatedDurationS)} />
      {pace && <StatBlock label="Pace" value={pace} />}
    </div>
  );
}
