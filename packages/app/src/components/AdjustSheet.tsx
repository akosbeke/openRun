import { useId } from 'react';
import type { FC } from 'react';
import type { Plan } from '@plansays/engine';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import type { IconName } from './ui/Icon';
import { Row } from './ui/Row';

// Without onSelect the sub line says why the option is off
type Option = {
  icon: IconName;
  words: { title: string; row?: string; sub: string };
  onSelect?: () => void;
};

function OptionGroup({ title, options }: { title: string; options: readonly Option[] }) {
  const id = useId();
  return (
    <section>
      <h3 className="sheet-group" id={id}>
        {title}
      </h3>
      <ul className="rows" aria-labelledby={id}>
        {options.map(({ icon, words, onSelect }) => (
          <li key={words.title}>
            <Row
              icon={icon}
              title={words.row ?? words.title}
              ownWords
              sub={words.sub}
              disabled={onSelect === undefined}
              onClick={() => onSelect?.()}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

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
  const { title, note, group, option } = useText().adjust;
  const { kind } = plan.request;
  return (
    <SheetForm title={title} sub={note} onClose={onClose} actions={null}>
      <OptionGroup
        title={group.life}
        options={[
          { icon: 'heart', words: option.ease, onSelect: onEase },
          { icon: 'away', words: option.away, onSelect: onAway },
          { icon: 'mountain', words: option.altitude, onSelect: onAltitude },
        ]}
      />
      <OptionGroup
        title={group.add}
        options={[
          kind === 'race'
            ? { icon: 'flag', words: option.tuneUp, onSelect: onTuneUp }
            : { icon: 'flag', words: { ...option.tuneUp, sub: option.tuneUp.noRace } },
          { icon: 'plus', words: option.activity, onSelect: onActivity },
        ]}
      />
      <OptionGroup
        title={group.change}
        options={[
          { icon: 'swap', words: option.days, onSelect: onDays },
          { icon: 'bars', words: option.style, onSelect: onStyle },
          // A run/walk plan has no paces to recalibrate
          ...(kind === 'runWalk'
            ? []
            : [{ icon: 'today', words: option.raceTime, onSelect: onRaceTime } as const]),
          ...(kind === 'race'
            ? [{ icon: 'target', words: option.goalTime, onSelect: onGoal } as const]
            : []),
        ]}
      />
    </SheetForm>
  );
};
