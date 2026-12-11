import type { Plan, RaceSession } from '@openrun/engine';
import { formatKm, formatRaceTime } from '../lib/format';
import { StatBlock } from './StatBlock';

export function RaceSummary({ plan, race }: { plan: Plan; race: RaceSession }) {
  const name = plan.request.kind === 'race' ? plan.request.race.name : undefined;
  return (
    <>
      <h1 className="display">{name ?? race.name}</h1>
      <div className="stats">
        <StatBlock label="Distance" value={formatKm(race.distanceM)} />
        <StatBlock label="Target" value={formatRaceTime(race.targetTimeS)} />
      </div>
    </>
  );
}
