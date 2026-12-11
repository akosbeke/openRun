import { useEffect } from 'react';
import type { FC } from 'react';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

const COMMON: readonly { minutes: number; label: string; detail?: string }[] = [
  { minutes: 0, label: 'Not yet', detail: 'We start with short jogs between walks.' },
  { minutes: 1, label: '1 minute' },
  { minutes: 5, label: '5 minutes' },
  { minutes: 10, label: '10 minutes' },
  { minutes: 20, label: '20 minutes' },
];

export const RunWalkStep: FC<StepProps> = ({ draft, update }) => {
  const minutes = draft.runWalk?.minutes;
  const set = (value: number) => update({ runWalk: { ...draft.runWalk, minutes: value } });

  // The stepper shows 0 and "Not yet" is selected, so 0 is the stored answer too
  useEffect(() => {
    if (minutes === undefined) set(0);
  });

  return (
    <div className="setup-fields">
      <Stepper
        label="Minutes, at an easy pace"
        value={minutes ?? 0}
        min={0}
        max={30}
        decreaseLabel="Fewer minutes"
        increaseLabel="More minutes"
        onChange={set}
      />
      <ChoiceGroup label="Common answers">
        {COMMON.map(({ minutes: value, label, detail }) => (
          <ChoiceRow
            key={value}
            variant="line"
            label={label}
            detail={detail}
            selected={minutes === value}
            onSelect={() => set(value)}
          />
        ))}
      </ChoiceGroup>
    </div>
  );
};
