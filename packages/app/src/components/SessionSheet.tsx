import type { FC } from 'react';
import { conditionsOn, logFor, paceTargetsAtSeaLevel, shortenLimits } from '@openrun/engine';
import type { IsoDate, Plan, RunSession, StrengthSession } from '@openrun/engine';
import { moveDays } from './MoveSheet';
import { SheetForm } from './SheetForm';
import type { IconName } from './ui/Icon';
import { Row } from './ui/Row';

// Without onSelect the sub line says why the option is off
type Option = { icon: IconName; title: string; sub: string; onSelect?: () => void };

export const SessionSheet: FC<{
  plan: Plan;
  session: RunSession | StrengthSession;
  today: IsoDate;
  // The plan's last day in its chain
  until?: IsoDate;
  onMove: () => void;
  onShorten: () => void;
  onHeat: () => void;
  onClose: () => void;
}> = ({ plan, session, today, until, onMove, onShorten, onHeat, onClose }) => {
  const move: Option = {
    icon: 'swap',
    title: 'Move to another day',
    ...(moveDays(plan, session, today, until).length > 0
      ? { sub: 'Within this week', onSelect: onMove }
      : { sub: 'No free day this week' }),
  };
  const shorten = (run: RunSession): Option => ({
    icon: 'bars',
    title: 'Shorten',
    ...(shortenLimits(plan, run.id, today) !== undefined
      ? { sub: 'Same session, less time', onSelect: onShorten }
      : {
          sub:
            run.templateId === 'time-trial-5k'
              ? "A time trial can't be shortened"
              : 'Already as short as it goes',
        }),
  });
  // A run that is already hot keeps the row on, so the runner can clear it
  const heat = (run: RunSession): Option => ({
    icon: 'sliders',
    title: 'Hot day',
    ...(logFor(plan, run.id) !== undefined
      ? { sub: 'Already run' }
      : run.date < today
        ? { sub: 'In the past' }
        : !paceTargetsAtSeaLevel(run) && conditionsOn(plan, run.date).heat === undefined
          ? { sub: 'No pace targets to ease' }
          : { sub: 'Eases the paces for the heat', onSelect: onHeat }),
  });
  const options = [move, ...(session.kind === 'run' ? [shorten(session), heat(session)] : [])];

  return (
    <SheetForm title="Change this session" onClose={onClose} actions={null}>
      <ul className="rows">
        {options.map(({ icon, title, sub, onSelect }) => (
          <li key={title}>
            <Row
              icon={icon}
              title={title}
              sub={sub}
              disabled={onSelect === undefined}
              onClick={() => onSelect?.()}
            />
          </li>
        ))}
      </ul>
    </SheetForm>
  );
};
