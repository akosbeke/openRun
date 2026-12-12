import type { FC } from 'react';
import type { Plan } from '@openrun/engine';
import { Sheet } from './Sheet';

type Option = { title: string; desc: string; onSelect?: () => void; note?: string };

export const AdjustSheet: FC<{
  plan: Plan;
  onClose: () => void;
  onRaceTime: () => void;
  onAway: () => void;
  onEase: () => void;
  onTuneUp: () => void;
  onDays: () => void;
  onStyle: () => void;
  onGoal: () => void;
}> = ({ plan, onClose, onRaceTime, onAway, onEase, onTuneUp, onDays, onStyle, onGoal }) => {
  // A run/walk plan has no paces to recalibrate
  const raceTime: Option[] =
    plan.request.kind === 'runWalk'
      ? []
      : [
          {
            title: 'Update race time',
            desc: 'A new result or a better estimate. Paces follow.',
            onSelect: onRaceTime,
          },
        ];
  const goal: Option[] =
    plan.request.kind === 'race'
      ? [
          {
            title: 'Goal time',
            desc: "Set or clear a goal for race day. Paces don't change.",
            onSelect: onGoal,
          },
        ]
      : [];
  const options: Option[] = [
    { title: 'Going away', desc: 'Holiday or travel. Eases the days around it.', onSelect: onAway },
    {
      title: 'Not feeling 100%',
      desc: 'Easier sessions and no pace targets for 3–14 days.',
      onSelect: onEase,
    },
    {
      title: 'Add a tune-up race',
      desc: 'Taper and recover around a shorter race.',
      ...(plan.request.kind === 'race'
        ? { onSelect: onTuneUp }
        : { note: 'Only for plans with a goal race.' }),
    },
    ...raceTime,
    ...goal,
    {
      title: 'Change running days',
      desc: 'Available days, long-run day, runs per week.',
      onSelect: onDays,
    },
    {
      title: 'Volume and difficulty',
      desc: 'Steady or progressive, comfortable to challenging.',
      onSelect: onStyle,
    },
    { title: 'Strength setup', desc: 'Sessions per week, leg-day placement, openGym.' },
  ];

  return (
    <Sheet title="Adjust your plan" onClose={onClose}>
      <header className="adjust-head">
        <h2 className="adjust-title">Adjust your plan</h2>
        <p className="adjust-subtitle">Every change shows a preview before anything moves.</p>
      </header>
      <ul className="adjust-options">
        {options.map(({ title, desc, onSelect, note }) => (
          <li key={title}>
            <button
              type="button"
              className="adjust-option"
              disabled={onSelect === undefined}
              onClick={onSelect}
            >
              <span className="adjust-option-title">{title}</span>
              <span className="adjust-option-desc">{desc}</span>
              {onSelect === undefined && (
                <span className="adjust-option-later">{note ?? 'Coming later'}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
};
