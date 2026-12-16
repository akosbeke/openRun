import type { IsoDate, Plan, RaceSession } from '@openrun/engine';
import { formatRaceRange, formatRaceTime } from '../lib/format';
import { fitnessSourceLines } from '../lib/raceStats';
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
