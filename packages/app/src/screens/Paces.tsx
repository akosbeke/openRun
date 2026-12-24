import type { FC } from 'react';
import type { IsoDate, Plan, RaceSession } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { BackLink } from '../components/BackLink';
import { PlanDetails } from '../components/PlanEnd';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Row } from '../components/ui/Row';
import { raceSession } from '../lib/dates';
import { fitnessSourceLines } from '../lib/raceStats';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

type Props = { plan: Plan; date: IsoDate; today: IsoDate };

function FitnessToday({ plan, date, today, race }: Props & { race: RaceSession }) {
  const unit = useUnit();
  const text = useText();
  return (
    <Group>
      <Row
        title={text.plan.session.figure.fitnessToday}
        sub={fitnessSourceLines(plan, today, unit, text).map((line, i) => (
          <span key={i} className="row-sub-line">
            {unbroken(line)}{' '}
          </span>
        ))}
        value={text.format.raceTime(race.targetTimeS)}
        href={toHash({ name: 'insights' }, date)}
      />
    </Group>
  );
}

export const Paces: FC<Props> = ({ plan, date, today }) => {
  const { shared } = useText();
  const race = raceSession(plan);
  return (
    <div className="plan">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'plan' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.paces}
        ownWords
      />
      {race && <FitnessToday plan={plan} date={date} today={today} race={race} />}
      <PlanDetails plan={plan} />
    </div>
  );
};
