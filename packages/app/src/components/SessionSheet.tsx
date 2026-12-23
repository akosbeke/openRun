import type { FC } from 'react';
import { conditionsOn, logFor, paceTargetsAtSeaLevel, shortenLimits } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, StrengthSession } from '@plansays/engine';
import { useText } from '../lib/text';
import { moveDays } from './MoveSheet';
import { SheetForm } from './SheetForm';
import type { IconName } from './ui/Icon';
import { Row } from './ui/Row';

// Without onSelect the sub line says why the option is off
type Option = {
  id: 'move' | 'shorten' | 'heat';
  icon: IconName;
  title: string;
  sub: string;
  onSelect?: () => void;
};

type HeatOff = 'logged' | 'past' | 'noPaces';

// Why Hot day is off for a run; a run that is already hot keeps it on, so the runner can clear it
export function heatOff(plan: Plan, run: RunSession, today: IsoDate): HeatOff | undefined {
  if (logFor(plan, run.id) !== undefined) return 'logged';
  if (run.date < today) return 'past';
  if (!paceTargetsAtSeaLevel(run) && conditionsOn(plan, run.date).heat === undefined) {
    return 'noPaces';
  }
  return undefined;
}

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
  const { adjust } = useText();
  const words = adjust.sessionOption;
  const move: Option = {
    id: 'move',
    icon: 'swap',
    title: words.move.title,
    ...(moveDays(plan, session, today, until).length > 0
      ? { sub: words.move.sub, onSelect: onMove }
      : { sub: words.move.noFreeDay }),
  };
  const shorten = (run: RunSession): Option => ({
    id: 'shorten',
    icon: 'bars',
    title: words.shorten.title,
    ...(shortenLimits(plan, run.id, today) !== undefined
      ? { sub: words.shorten.sub, onSelect: onShorten }
      : {
          sub:
            run.templateId === 'time-trial-5k' ? words.shorten.timeTrial : words.shorten.shortest,
        }),
  });
  const heat = (run: RunSession): Option => {
    const off = heatOff(plan, run, today);
    return {
      id: 'heat',
      icon: 'sliders',
      title: words.heat.title,
      ...(off === undefined
        ? { sub: words.heat.sub, onSelect: onHeat }
        : { sub: words.heat.off[off] }),
    };
  };
  const options = [move, ...(session.kind === 'run' ? [shorten(session), heat(session)] : [])];

  return (
    <SheetForm title={adjust.sessionTitle} onClose={onClose} actions={null}>
      <ul className="rows">
        {options.map(({ id, icon, title, sub, onSelect }) => (
          <li key={id}>
            <Row
              icon={icon}
              title={title}
              ownWords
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
