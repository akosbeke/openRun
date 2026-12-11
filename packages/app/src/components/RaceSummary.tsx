import type { Plan, RaceSession, TuneUpSession } from '@openrun/engine';
import { formatKm, formatRaceTime } from '../lib/format';
import { raceTitle, tuneUpTarget } from '../lib/session';
import { StatBlock } from './StatBlock';

export function RaceSummary({ plan, race }: { plan: Plan; race: RaceSession | TuneUpSession }) {
  const fallback = race.name || `${formatKm(race.distanceM)} race`;
  const title = race.kind === 'race' ? raceTitle(plan, fallback) : fallback;
  return (
    <>
      {race.kind === 'tuneUp' && <p className="label">Tune-up</p>}
      <h1 className="display">{title}</h1>
      <div className="stats">
        <StatBlock label="Distance" value={formatKm(race.distanceM)} />
        <StatBlock
          label="Target"
          value={race.kind === 'tuneUp' ? tuneUpTarget(race) : formatRaceTime(race.targetTimeS)}
        />
      </div>
    </>
  );
}
