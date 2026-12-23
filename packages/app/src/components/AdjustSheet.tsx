import type { FC } from 'react';
import type { Plan } from '@plansays/engine';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import type { IconName } from './ui/Icon';
import { Row } from './ui/Row';

// Without onSelect the sub line says why the option is off
type Option = { id: string; icon: IconName; title: string; sub: string; onSelect?: () => void };

export const AdjustSheet: FC<{
  plan: Plan;
  onClose: () => void;
  onRaceTime: () => void;
  onAway: () => void;
  onAltitude: () => void;
  onEase: () => void;
  onTuneUp: () => void;
  onActivity: () => void;
  onDays: () => void;
  onStyle: () => void;
  onGoal: () => void;
}> = ({
  plan,
  onClose,
  onRaceTime,
  onAway,
  onAltitude,
  onEase,
  onTuneUp,
  onActivity,
  onDays,
  onStyle,
  onGoal,
}) => {
  const { adjust } = useText();
  const words = adjust.option;
  const { tuneUp } = words;
  const option = (
    id: Exclude<keyof typeof words, 'tuneUp'>,
    icon: IconName,
    onSelect?: () => void,
  ): Option => ({
    id,
    icon,
    title: words[id].title,
    sub: words[id].sub,
    ...(onSelect && { onSelect }),
  });
  const { kind } = plan.request;
  const options: Option[] = [
    option('away', 'away', onAway),
    option('altitude', 'away', onAltitude),
    option('ease', 'heart', onEase),
    {
      id: 'tuneUp',
      icon: 'flag',
      title: tuneUp.title,
      ...(kind === 'race' ? { sub: tuneUp.sub, onSelect: onTuneUp } : { sub: tuneUp.noRace }),
    },
    option('activity', 'plus', onActivity),
    // A run/walk plan has no paces to recalibrate
    ...(kind === 'runWalk' ? [] : [option('raceTime', 'today', onRaceTime)]),
    ...(kind === 'race' ? [option('goalTime', 'target', onGoal)] : []),
    option('days', 'swap', onDays),
    option('style', 'bars', onStyle),
    option('strength', 'strength'),
  ];

  return (
    <SheetForm title={adjust.title} onClose={onClose} actions={null}>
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
      <p className="sheet-note">{adjust.note}</p>
    </SheetForm>
  );
};
