import type { Plan, RaceSession } from '@openrun/engine';
import { formatKm, formatRaceTime } from '../lib/format';
import { raceTitle } from '../lib/session';
import { StatBlock } from './StatBlock';

export function RaceSummary({ plan, race }: { plan: Plan; race: RaceSession }) {
  const title = raceTitle(plan, race.name || `${formatKm(race.distanceM)} race`);
  return (
    <>
      <h1 className="display">{title}</h1>
      <div className="stats">
        <StatBlock label="Distance" value={formatKm(race.distanceM)} />
        <StatBlock label="Target" value={formatRaceTime(race.targetTimeS)} />
      </div>
    </>
  );
}
