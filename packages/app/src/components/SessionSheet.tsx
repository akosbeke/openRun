import type { FC } from 'react';
import { shortenLimits } from '@openrun/engine';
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
  onClose: () => void;
}> = ({ plan, session, today, until, onMove, onShorten, onClose }) => {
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
  const options = [move, ...(session.kind === 'run' ? [shorten(session)] : [])];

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
