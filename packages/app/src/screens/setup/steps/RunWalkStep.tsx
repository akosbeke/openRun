import { useEffect } from 'react';
import type { FC } from 'react';
import { useText } from '../../../lib/text';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

const COMMON_MINUTES = [1, 5, 10, 20];

export const RunWalkStep: FC<StepProps> = ({ draft, update }) => {
  const {
    setup: { runWalk: words },
  } = useText();
  const minutes = draft.runWalk?.minutes;
  const set = (value: number) => update({ runWalk: { ...draft.runWalk, minutes: value } });

  // The stepper shows 0 and "Not yet" is selected, so 0 is the stored answer too
  useEffect(() => {
    if (minutes === undefined) set(0);
  });

  return (
    <div className="setup-fields">
      <Stepper
        label={words.minutes}
        value={minutes ?? 0}
        min={0}
        max={30}
        decreaseLabel={words.fewerMinutes}
        increaseLabel={words.moreMinutes}
        onChange={set}
      />
      <ChoiceGroup label={words.commonAnswers}>
        <ChoiceRow {...words.notYet} selected={minutes === 0} onSelect={() => set(0)} />
        {COMMON_MINUTES.map((value) => (
          <ChoiceRow
            key={value}
            label={words.canRun(value)}
            selected={minutes === value}
            onSelect={() => set(value)}
          />
        ))}
      </ChoiceGroup>
    </div>
  );
};
