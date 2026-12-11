import type { RunSession } from '@openrun/engine';
import { formatAbout, formatKm } from '../lib/format';
import { mainPaceText } from '../lib/session';
import type { Mode } from '../lib/session';
import { StatBlock } from './StatBlock';

export function RunStats({ run, mode = 'outdoor' }: { run: RunSession; mode?: Mode }) {
  const pace = mainPaceText(run, mode);
  return (
    <div className="stats">
      {run.estimatedDistanceM !== undefined && (
        <StatBlock label="Distance" value={formatKm(run.estimatedDistanceM)} />
      )}
      <StatBlock label="Time" value={formatAbout(run.estimatedDurationS)} />
      {pace && <StatBlock label="Pace" value={pace} />}
    </div>
  );
}
