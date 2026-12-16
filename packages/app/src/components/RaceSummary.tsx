import type { IsoDate, Plan, RaceSession, TuneUpSession } from '@openrun/engine';
import { formatDistance, formatRaceDistance, formatRaceRange, formatRaceTime } from '../lib/format';
import { fitnessSourceLines } from '../lib/raceStats';
import { raceTitle, tuneUpTarget } from '../lib/session';
import { useUnit } from '../lib/unit';
import { StatBlock } from './StatBlock';

export function RaceFigures({
  plan,
  race,
  today,
  fitnessHref,
}: {
  plan: Plan;
  race: RaceSession;
  today: IsoDate;
  fitnessHref?: string;
}) {
  const unit = useUnit();
  return (
    <>
      {race.forecast && (
        <StatBlock
          label="Estimated finish"
          value={formatRaceRange(race.forecast.fastS, race.forecast.slowS)}
        />
      )}
      <StatBlock
        label="Fitness today"
        value={formatRaceTime(race.targetTimeS)}
        note={fitnessSourceLines(plan, today, unit)}
        {...(fitnessHref !== undefined && { href: fitnessHref })}
      />
      {race.goalTimeS !== undefined && (
        <StatBlock label="Your goal" value={formatRaceTime(race.goalTimeS)} />
      )}
    </>
  );
}

export function RaceSummary({
  plan,
  race,
  today,
}: {
  plan: Plan;
  race: RaceSession | TuneUpSession;
  today: IsoDate;
}) {
  const unit = useUnit();
  const fallback = race.name || `${formatRaceDistance(race.distanceM, unit)} race`;
  const title = race.kind === 'race' ? raceTitle(plan, fallback) : fallback;
  return (
    <>
      {race.kind === 'tuneUp' && <p className="label">Tune-up</p>}
      <h1 className="display">{title}</h1>
      <div className={race.kind === 'race' ? 'stats stats-stacked' : 'stats'}>
        <StatBlock label="Distance" value={formatDistance(race.distanceM, unit)} />
        {race.kind === 'tuneUp' ? (
          <StatBlock label="Target" value={tuneUpTarget(race)} />
        ) : (
          <RaceFigures plan={plan} race={race} today={today} />
        )}
      </div>
    </>
  );
}
