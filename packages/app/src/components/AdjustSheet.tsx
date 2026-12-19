import type { FC } from 'react';
import type { Plan } from '@openrun/engine';
import { SheetForm } from './SheetForm';
import type { IconName } from './ui/Icon';
import { Row } from './ui/Row';

// Without onSelect the sub line says why the option is off
type Option = { icon: IconName; title: string; sub: string; onSelect?: () => void };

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
  // A run/walk plan has no paces to recalibrate
  const raceTime: Option[] =
    plan.request.kind === 'runWalk'
      ? []
      : [
          {
            icon: 'today',
            title: 'Update race time',
            sub: 'Your paces follow',
            onSelect: onRaceTime,
          },
        ];
  const goal: Option[] =
    plan.request.kind === 'race'
      ? [
          {
            icon: 'target',
            title: 'Goal time',
            sub: "For race day. Paces don't change",
            onSelect: onGoal,
          },
        ]
      : [];
  const options: Option[] = [
    { icon: 'away', title: 'Going away', sub: 'Eases the days around it', onSelect: onAway },
    { icon: 'away', title: 'At altitude', sub: 'Eases the paces up high', onSelect: onAltitude },
    {
      icon: 'heart',
      title: 'Not feeling 100%',
      sub: 'Easier sessions for 3–14 days',
      onSelect: onEase,
    },
    {
      icon: 'flag',
      title: 'Add a tune-up race',
      ...(plan.request.kind === 'race'
        ? { sub: 'Taper and recover around it', onSelect: onTuneUp }
        : { sub: 'Only for plans with a goal race.' }),
    },
    {
      icon: 'plus',
      title: 'Add an activity',
      sub: 'A hike, a ride, a ski day',
      onSelect: onActivity,
    },
    ...raceTime,
    ...goal,
    {
      icon: 'swap',
      title: 'Change running days',
      sub: 'Days, long run, runs per week',
      onSelect: onDays,
    },
    {
      icon: 'bars',
      title: 'Volume and difficulty',
      sub: 'Steady to challenging',
      onSelect: onStyle,
    },
    { icon: 'strength', title: 'Strength setup', sub: 'Coming later' },
  ];

  return (
    <SheetForm title="Adjust your plan" onClose={onClose} actions={null}>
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
      <p className="sheet-note">You see every change before it happens.</p>
    </SheetForm>
  );
};
